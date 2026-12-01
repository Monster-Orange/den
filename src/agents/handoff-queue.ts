import * as fs from "fs";
import * as path from "path";
import {
  agentFilesDir,
  writePrivate,
  type AgentRecord,
} from "../shared/agents/records.js";
import { HANDOFF_QUEUE_MINUTES_DEFAULT } from "../shared/den-config.js";
import { NotificationStore } from "../notifications/notifications.js";

type AgentsResolved = {
  stateDir(): string;
  agentsConfig(): { handoffQueueMs: number };
};

export const HANDOFF_QUEUED_FILE = "handoff-queued.json";

export interface QueuedHandoff {
  relaunch: boolean;
  at: string;
  session: string;
}

type StateDir = Pick<AgentsResolved, "stateDir">;

const queuedFile = (d: StateDir, id: string) =>
  path.join(agentFilesDir(d.stateDir(), id), HANDOFF_QUEUED_FILE);

export function readQueuedHandoff(
  d: StateDir,
  id: string,
): QueuedHandoff | null {
  let v: unknown;
  try {
    v = JSON.parse(fs.readFileSync(queuedFile(d, id), "utf-8"));
  } catch {
    return null;
  }
  const o = (v ?? {}) as Record<string, unknown>;
  if (typeof o.at !== "string" || typeof o.session !== "string") return null;
  return { relaunch: o.relaunch === true, at: o.at, session: o.session };
}

export function queuedHandoff(
  d: StateDir,
  rec: AgentRecord,
): QueuedHandoff | null {
  const q = readQueuedHandoff(d, rec.id);
  if (!q || rec.stoppedAt || rec.endedAt) return null;
  return rec.session?.id === q.session ? q : null;
}

export function queueHandoff(
  d: AgentsResolved,
  rec: AgentRecord,
  relaunch: boolean,
  now: Date = new Date(),
): { already: boolean; relaunchAdded?: true; q: QueuedHandoff } {
  const had = queuedHandoff(d, rec);
  if (had && relaunch && !had.relaunch) {
    const q = { ...had, relaunch: true };
    writePrivate(queuedFile(d, rec.id), JSON.stringify(q, null, 2) + "\n");
    return { already: true, relaunchAdded: true, q };
  }
  if (had) return { already: true, q: had };
  const q = { relaunch, at: now.toISOString(), session: rec.session.id };
  writePrivate(queuedFile(d, rec.id), JSON.stringify(q, null, 2) + "\n");
  return { already: false, q };
}

export function clearQueuedHandoff(d: AgentsResolved, id: string): boolean {
  try {
    fs.unlinkSync(queuedFile(d, id));
    return true;
  } catch {
    return false;
  }
}

export function cancelQueuedHandoff(
  d: AgentsResolved,
  rec: AgentRecord,
): boolean {
  const live = queuedHandoff(d, rec) !== null;
  clearQueuedHandoff(d, rec.id);
  return live;
}

export function handoffQueueMsOf(d: AgentsResolved): number {
  try {
    return d.agentsConfig().handoffQueueMs;
  } catch {
    return HANDOFF_QUEUE_MINUTES_DEFAULT * 60_000;
  }
}

export function tellTurnWaitExpired(
  d: AgentsResolved,
  rec: AgentRecord,
  what: "handoff" | "persona change",
): boolean {
  const name = rec.displayName || rec.persona || rec.id;
  const minutes = Math.round(handoffQueueMsOf(d) / 60_000);
  try {
    new NotificationStore(d.stateDir()).add({
      kind: "waiting",
      subject: `agent:${rec.id}`,
      scope: `workspace/${rec.workspace}`,
      text: `${name}'s queued ${what} expired: Den didn't see its turn end within ${minutes} min. Ask again, or do it now to interrupt it.`,
      msg: { key: "bell.m.turnWaitExpired", vars: { name, minutes } },
      link: `/agents?project=${encodeURIComponent(rec.workspace)}`,
    });
    return true;
  } catch {
    return false;
  }
}

export function handoffQueuedField(
  stateDir: string,
  rec: AgentRecord,
): { handoffQueued?: { relaunch: boolean; at: string } } {
  const q = queuedHandoff({ stateDir: () => stateDir }, rec);
  return q ? { handoffQueued: { relaunch: q.relaunch, at: q.at } } : {};
}
