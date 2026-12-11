import * as fs from "fs";
import * as path from "path";
import {
  agentFilesDir,
  writePrivate,
  type AgentRecord,
} from "../shared/agents/records.js";
import { NotificationStore } from "../notifications/notifications.js";

const GUARD_FILE = "rotation-guard.json";

interface Guard {
  overStart?: boolean;
  heldAfter?: string;
}

const guardFile = (stateDir: string, id: string) =>
  path.join(agentFilesDir(stateDir, id), GUARD_FILE);

function readGuard(stateDir: string, id: string): Guard {
  try {
    const v = JSON.parse(fs.readFileSync(guardFile(stateDir, id), "utf-8"));
    return v && typeof v === "object" ? (v as Guard) : {};
  } catch {
    return {};
  }
}

const writeGuard = (stateDir: string, id: string, g: Guard) =>
  writePrivate(guardFile(stateDir, id), JSON.stringify(g, null, 2) + "\n");

const nameOf = (rec: AgentRecord) => rec.displayName || rec.persona || rec.id;

function tell(
  stateDir: string,
  rec: AgentRecord,
  text: string,
  msg: { key: string; vars: Record<string, string | number> },
): void {
  try {
    new NotificationStore(stateDir).add({
      kind: "waiting",
      subject: `agent:${rec.id}`,
      scope: `workspace/${rec.workspace}`,
      text,
      msg,
      link: `/agents?project=${encodeURIComponent(rec.workspace)}`,
    });
  } catch {
    return;
  }
}

export function noteStartSize(
  stateDir: string,
  rec: AgentRecord,
  tokens: number,
  limit: number,
): void {
  const g = readGuard(stateDir, rec.id);
  const over = tokens > limit;
  if (over === Boolean(g.overStart)) return;
  writeGuard(stateDir, rec.id, { ...g, overStart: over });
  if (over)
    tell(
      stateDir,
      rec,
      `${nameOf(rec)} starts at ${tokens} tokens, over the ${limit} limit, so Den waits until it has grown by 50000 more. Raise its context size limit to avoid this.`,
      {
        key: "bell.m.contextStartOver",
        vars: { name: nameOf(rec), tokens, limit },
      },
    );
}

export function autoRelaunchHeld(
  stateDir: string,
  rec: AgentRecord,
  gapMinutes: number,
  now: Date,
): boolean {
  const last = (rec.rotations ?? []).filter((e) => e.auto).at(-1)?.at;
  if (!last || now.getTime() - Date.parse(last) >= gapMinutes * 60_000)
    return false;
  const g = readGuard(stateDir, rec.id);
  if (g.heldAfter !== last) {
    writeGuard(stateDir, rec.id, { ...g, heldAfter: last });
    tell(
      stateDir,
      rec,
      `${nameOf(rec)} is due again, but Den relaunched it less than ${gapMinutes} minutes ago, so it waits.`,
      {
        key: "bell.m.relaunchHeld",
        vars: { name: nameOf(rec), minutes: gapMinutes },
      },
    );
  }
  return true;
}
