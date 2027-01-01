import { bareIds } from "./handback.js";

export const HANDOFF_PARTS = [
  "Objective",
  "State",
  "Open items",
  "How to QA",
  "Next step",
] as const;
export type HandoffPart = (typeof HANDOFF_PARTS)[number];

export const HANDOFF_MAX_CHARS = 20_000;
export const HANDOFF_HARD_MAX_CHARS = 5 * HANDOFF_MAX_CHARS;

export interface HandoffResult {
  ok: boolean;
  problems: string[];
  warnings: string[];
}

const LABEL = new RegExp(
  `^\\s*(?:[-*+]\\s+)?(#{1,6}\\s+)?(?:\\*\\*|__)?(${HANDOFF_PARTS.map((p) =>
    p.replace(/ /g, "\\s+"),
  ).join("|")})(?:\\*\\*|__)?\\s*(:)?(?:\\*\\*|__)?\\s*(.*)$`,
  "i",
);

function canonical(label: string): HandoffPart {
  const l = label.replace(/\s+/g, " ").toLowerCase();
  return HANDOFF_PARTS.find((p) => p.toLowerCase() === l)!;
}

export function handoffParts(text: string): Map<HandoffPart, string[]> {
  const found = new Map<HandoffPart, string[]>();
  let cur: HandoffPart | null = null;
  let fence = false;
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const fenceLine = /^\s*(```|~~~)/.test(line);
    if (fenceLine) fence = !fence;
    const m = fence || fenceLine ? null : LABEL.exec(line);
    if (m && (m[3] || (m[1] && !m[4].trim()))) {
      cur = canonical(m[2]);
      const body = m[4].trim();
      found.set(cur, body ? [body] : []);
      continue;
    }
    if (!fence && /^\s*#{1,6}\s/.test(line)) {
      cur = null;
      continue;
    }
    if (cur && line.trim()) found.get(cur)!.push(line.trim());
  }
  return found;
}

export function checkHandoff(text: string): HandoffResult {
  const s = String(text ?? "");
  const problems: string[] = [];
  const warnings: string[] = [];
  if (!s.trim())
    return {
      ok: false,
      warnings: [],
      problems: [
        `The handoff is empty. Write ${HANDOFF_PARTS.map((p) => `"## ${p}"`).join(", ")}, each with its part filled in.`,
      ],
    };
  const found = handoffParts(s);
  for (const part of HANDOFF_PARTS) {
    const body = found.get(part);
    if (body === undefined) problems.push(`Missing "## ${part}". Add it.`);
    else if (!body.join(" ").trim())
      problems.push(`"## ${part}" is empty. Fill it in.`);
  }
  if (s.length > HANDOFF_HARD_MAX_CHARS)
    problems.push(
      `The handoff is ${s.length} characters long, past the ${HANDOFF_HARD_MAX_CHARS} Den accepts. Cut it down: it is the first thing the next agent reads.`,
    );
  else if (s.length > HANDOFF_MAX_CHARS)
    warnings.push(
      `The handoff is ${s.length} characters long. Keep it under ${HANDOFF_MAX_CHARS}: it is the next session's first prompt.`,
    );
  for (const id of bareIds(s))
    warnings.push(
      `"${id}" is not explained. Say what it is, e.g. "${id} (what it is)".`,
    );
  return { ok: problems.length === 0, problems, warnings };
}

export function relaunchStop(id: string, due: boolean, auto?: boolean) {
  return {
    how: {
      swap: true,
      ...(due ? { relaunch: { auto: auto === true } } : {}),
    },
    late: due
      ? `agent ${id} is still stopping; Den relaunches it once it has stopped`
      : `agent ${id} is still stopping; try again`,
  };
}
