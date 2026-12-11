import * as fs from "fs";
import * as path from "path";
import { writePrivate } from "../shared/agents/records.js";
import type { NotificationStore } from "../notifications/notifications.js";

export const RELEASE_STEP_CODES = [
  "pr_unmerged",
  "dev_tag_no_verdict",
  "bed_pass_no_promote",
  "promote_refused",
  "promote_no_npm",
  "agent_waiting",
] as const;

export type ReleaseStepCode = (typeof RELEASE_STEP_CODES)[number];

export interface ReleaseStep {
  code: ReleaseStepCode;
  id: string;
  owner: string;
  backup: string;
  since: number;
  line: string;
  minutes?: number;
  repo?: string;
  refused?: { step: string; code: string };
}

export const STUCK_FILE = "coach-stuck.json";
export const STUCK_MSG_KEYS: Readonly<Record<ReleaseStepCode, string>> = {
  pr_unmerged: "bell.m.stuckPr",
  dev_tag_no_verdict: "bell.m.stuckTag",
  bed_pass_no_promote: "bell.m.stuckBed",
  promote_refused: "bell.m.stuckRefused",
  promote_no_npm: "bell.m.stuckPromote",
  agent_waiting: "bell.m.stuckWaiting",
};

type Bell = Pick<NotificationStore, "add">;

function readSeen(file: string): string[] {
  try {
    const v = JSON.parse(fs.readFileSync(file, "utf-8")) as unknown;
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function checkStuck(
  stateDir: string,
  steps: readonly ReleaseStep[],
  o: {
    now: number;
    minutes: number;
    unknown?: readonly ReleaseStepCode[];
    due?: ReleaseStep[];
  },
  bell: Bell,
): { sent: number } {
  const file = path.join(stateDir, STUCK_FILE);
  const seen = new Set(readSeen(file));
  const keep: string[] = [...seen].filter((k) =>
    (o.unknown ?? []).some((c) => k.startsWith(`${c}:`)),
  );
  let sent = 0;
  for (const s of steps) {
    const stuckFor = Math.floor((o.now - s.since) / 60_000);
    if (stuckFor < (s.minutes ?? o.minutes)) continue;
    o.due?.push(s);
    const key = `${s.code}:${s.id}:${s.since}`;
    keep.push(key);
    if (seen.has(key)) continue;
    bell.add({
      kind: "waiting",
      subject: `record:stuck:${s.code}:${s.id}`,
      scope: "den/release",
      text: `${s.code} ${s.id} has not moved for ${stuckFor} minutes (${s.owner}). Paste: ${s.line}. Backup: ${s.backup}.`,
      msg: {
        key: STUCK_MSG_KEYS[s.code],
        vars: {
          id: s.id,
          owner: s.owner,
          minutes: stuckFor,
          line: s.line,
          backup: s.backup,
          ...s.refused,
        },
      },
    });
    sent++;
  }
  writePrivate(file, JSON.stringify(keep));
  return { sent };
}
