import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../shared/atomic-write.js";

export type JournalOutcome =
  | "received"
  | "repeat"
  | "refused"
  | "replaced"
  | "held"
  | "typed"
  | "done"
  | "failed"
  | "no-answer"
  | "passed";

export interface JournalEntry {
  at: string;
  id: string;
  agent: string;
  outcome: JournalOutcome;
  kind?: string;
  version?: number;
  thread?: string;
  url?: string;
  held?: string[];
  why?: string;
}

export const JOURNAL_MAX_BYTES = 1 << 20;

export function appendJournal(
  file: string,
  e: JournalEntry,
  maxBytes = JOURNAL_MAX_BYTES,
): void {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const line = JSON.stringify(e) + "\n";
    let size = 0;
    try {
      size = fs.statSync(file).size;
    } catch {
      /* empty */
    }
    const bytes = (t: string) => Buffer.byteLength(t, "utf8");
    const n = bytes(line);
    if (size + n > maxBytes) {
      const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
      const kept = lines.slice(Math.ceil(lines.length / 2));
      const text = () => kept.join("\n") + (kept.length ? "\n" : "");
      while (kept.length && bytes(text()) + n > maxBytes / 2) kept.shift();
      writeFileAtomic(file, text() + line, { mode: 0o600 });
    } else fs.appendFileSync(file, line, { mode: 0o600 });
    fs.chmodSync(file, 0o600);
  } catch {
    /* empty */
  }
}

export interface JournalSummary {
  counts: Partial<Record<JournalOutcome, number>>;
  lastTypedAt: number | null;
  file: string;
}

export function journalSummary(
  file: string,
  now: number,
  windowMs = 24 * 3600_000,
): JournalSummary | null {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
  const counts: JournalSummary["counts"] = {};
  let lastTypedAt: number | null = null;
  for (const l of text.split("\n")) {
    let e: Partial<JournalEntry>;
    try {
      e = JSON.parse(l) as Partial<JournalEntry>;
    } catch {
      continue;
    }
    const at = Date.parse(String(e.at));
    if (!Number.isFinite(at) || typeof e.outcome !== "string") continue;
    if (e.outcome === "typed") lastTypedAt = Math.max(lastTypedAt ?? 0, at);
    if (now - at > windowMs) continue;
    counts[e.outcome] = (counts[e.outcome] ?? 0) + 1;
  }
  return { counts, lastTypedAt, file };
}
