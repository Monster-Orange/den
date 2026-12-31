import type { AgentsResolved } from "./deps-cli.js";
import { rotationOf } from "./personas-cli.js";
import { relaunchAgent, type Relaunched } from "./relaunch-cli.js";
import { lockAgent, notBackAfterRestart } from "./lifecycle-cli.js";
import { NotificationStore } from "../notifications/notifications.js";
import { agentPagePath } from "../shared/agent-links.js";
import {
  readRecord,
  writeRecord,
  type AgentRecord,
} from "../shared/agents/records.js";

const START_TRIES = 3;
export const SLOW_STOP_SWEEPS = 8;

export async function sweepRelaunch(
  d: AgentsResolved,
  id: string,
  ws: string,
): Promise<Relaunched | undefined> {
  return lockAgent(d, id, async () => {
    const rec = readRecord(d.stateDir(), id);
    if (!rec || rec.endedAt) return undefined;
    const owed = rec.relaunchOwed;
    if (rec.stoppedAt && !owed) return undefined;
    try {
      return await relaunchAgent(d, id, ws, {
        auto: owed ? owed.auto === true : true,
      });
    } catch (e) {
      noteSlowStop(d, id);
      throw e;
    }
  });
}

function noteSlowStop(d: AgentsResolved, id: string): void {
  const rec = readRecord(d.stateDir(), id);
  const owed = rec?.relaunchOwed;
  if (!rec || !owed) return;
  const sweeps = (owed.sweeps ?? 0) + 1;
  writeRecord(d.stateDir(), { ...rec, relaunchOwed: { ...owed, sweeps } });
  if (sweeps !== SLOW_STOP_SWEEPS) return;
  const name = rec.displayName || rec.persona || id;
  const why = "it was asked to stop and is still running";
  try {
    new NotificationStore(d.stateDir()).add({
      kind: "waiting",
      subject: `agent:${id}`,
      scope: `workspace/${rec.workspace}`,
      text: `${name} didn't come back after a restart: ${why}`,
      msg: { key: "bell.m.restartFailed", vars: { name, why } },
      link: agentPagePath(rec.workspace, id),
    });
  } catch {
    return;
  }
}

export async function finishOwedRelaunch(
  d: AgentsResolved,
  seen: AgentRecord,
): Promise<Relaunched | undefined> {
  if (!seen.relaunchOwed) return undefined;
  const { id, workspace } = seen;
  return lockAgent(d, id, async () => {
    const rec = readRecord(d.stateDir(), id);
    const owed = rec?.relaunchOwed;
    if (!rec || !owed || rec.endedAt) return undefined;
    const giveUp = (why: string) =>
      notBackAfterRestart(d, id, workspace, why, { relaunchTried: true });
    const rot = rotationOf(d, rec);
    if (!rot?.ready) {
      const why = `its handoff can't be used: ${rot?.problems?.join(" ") || (rot?.due ? "it is missing" : "its rotation was reset")}`;
      giveUp(why);
      throw new Error(why);
    }
    try {
      return await relaunchAgent(d, id, workspace, {
        ...(owed.auto ? { auto: true } : {}),
      });
    } catch (e) {
      const tries = (owed.tries ?? 0) + 1;
      const now = readRecord(d.stateDir(), id);
      if (tries >= START_TRIES)
        giveUp(`relaunch from its handoff failed: ${(e as Error).message}`);
      else if (now?.relaunchOwed)
        writeRecord(d.stateDir(), {
          ...now,
          relaunchOwed: { ...now.relaunchOwed, tries },
        });
      throw e;
    }
  });
}
