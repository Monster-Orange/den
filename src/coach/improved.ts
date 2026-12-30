import type { ApplyLink } from "./applies.js";
import type { CoachFinding, FindingKind } from "./findings.js";

const MEASURE: Record<FindingKind, string> = {
  subagent_opus: "subagent_opus_pct",
  subagent_fork: "fork_calls",
  polling: "polls_per_day",
  no_rotation: "compactions",
  denials: "denials_per_day",
  transcript_size: "transcript_mb",
  ask_r12: "ask_r12_pass_pct",
  ask_wait: "ask_wait_min",
  msg_repeat: "sends_repeated",
  msg_no_reply: "sends_no_reply",
  repeat_ask: "judged_yes",
  trivial_ask: "judged_yes",
  relay: "judged_yes",
};

export const measureOf = (f: Pick<CoachFinding, "kind" | "evidence">) =>
  f.evidence?.[MEASURE[f.kind]];

export interface Improved {
  at: string;
  was?: number;
  now?: number;
  moved?: "up" | "down" | "same" | "cleared";
}

export function improvedOf(
  links: Record<string, ApplyLink>,
  viewOf: (approval: string) => { state: string; decidedAt?: string },
  ranAt: string | undefined,
  findings: readonly CoachFinding[],
  judged: readonly string[] = [],
): Record<string, Improved> {
  const out: Record<string, Improved> = {};
  for (const [id, link] of Object.entries(links)) {
    const v = viewOf(link.approval);
    if (v.state !== "applied") continue;
    const at = v.decidedAt ?? link.at;
    const was = link.was;
    if (!ranAt || Date.parse(ranAt) <= Date.parse(at) || was === undefined) {
      out[id] = { at };
      continue;
    }
    const kind = id.split(":")[0] as FindingKind;
    if (MEASURE[kind] === "judged_yes" && !judged.includes(kind)) {
      out[id] = { at };
      continue;
    }
    const f = findings.find((x) => x.id === id);
    const now = f ? measureOf(f) : undefined;
    out[id] =
      now === undefined
        ? { at, was, moved: "cleared" }
        : {
            at,
            was,
            now,
            moved: now > was ? "up" : now < was ? "down" : "same",
          };
  }
  return out;
}
