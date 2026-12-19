import * as fs from "fs";
import * as path from "path";
import * as readline from "readline";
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
  route?: string;
  count?: number;
}

const ENDS = new Set([
  "done",
  "failed",
  "no-answer",
  "refused",
  "passed",
  "replaced",
]);

function idOf(line: string): string {
  try {
    return String((JSON.parse(line) as { id?: unknown }).id);
  } catch {
    return "";
  }
}

function unfinishedIds(lines: string[]): Set<string> {
  const open = new Set<string>();
  for (const l of lines) {
    try {
      const e = JSON.parse(l) as { id?: unknown; outcome?: unknown };
      if (typeof e.id !== "string") continue;
      if (ENDS.has(String(e.outcome))) open.delete(e.id);
      else open.add(e.id);
    } catch {
      continue;
    }
  }
  return open;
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
      const open = unfinishedIds(lines);
      const cut = Math.floor(lines.length / 2);
      const kept = lines.filter((l, i) => i >= cut || open.has(idOf(l)));
      const text = () => kept.join("\n") + (kept.length ? "\n" : "");
      while (kept.length && bytes(text()) + n > maxBytes / 2) {
        const at = kept.findIndex((l) => !open.has(idOf(l)));
        kept.splice(at < 0 ? 0 : at, 1);
      }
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

export interface JournalEvent {
  at: string;
  outcome: JournalOutcome;
  kind?: string;
  version?: number;
  why?: string;
  route?: string;
  count?: number;
}

const WHY_CODE = /^[a-z0-9_]{1,40}$/;
export const JOURNAL_PAGE_DEFAULT = 50;
export const JOURNAL_PAGE_MAX = 200;

export interface JournalPage {
  events: JournalEvent[];
  counts: Partial<Record<JournalOutcome, number>>;
  next?: string;
}

export async function journalPage(
  file: string,
  q: { agent: string; id?: string; limit?: number; before?: number },
): Promise<JournalPage> {
  const limit = Math.min(
    JOURNAL_PAGE_MAX,
    Math.max(1, Math.floor(q.limit ?? JOURNAL_PAGE_DEFAULT)),
  );
  const counts: JournalPage["counts"] = {};
  const window: { n: number; id: string; e: JournalEvent }[] = [];
  let more = false;
  let n = 0;
  const lines = readline.createInterface({
    input: fs.createReadStream(file, { encoding: "utf8" }),
    crlfDelay: Infinity,
  });
  try {
    for await (const l of lines) {
      n += 1;
      let e: Partial<JournalEntry>;
      try {
        e = JSON.parse(l) as Partial<JournalEntry>;
      } catch {
        continue;
      }
      if (e.agent !== q.agent || (q.id !== undefined && e.id !== q.id))
        continue;
      if (typeof e.at !== "string" || typeof e.outcome !== "string") continue;
      const times =
        e.outcome === "held" && Number.isInteger(e.count) && e.count! > 1
          ? e.count!
          : 1;
      counts[e.outcome] = (counts[e.outcome] ?? 0) + times;
      if (q.before !== undefined && n >= q.before) continue;
      const why =
        typeof e.why === "string" && WHY_CODE.test(e.why) ? e.why : undefined;
      let folded = times;
      if (e.outcome === "held") {
        const at = window.findIndex(
          (w) => w.id === e.id && w.e.outcome === "held" && w.e.why === why,
        );
        if (at >= 0) folded += window.splice(at, 1)[0]!.e.count ?? 1;
      }
      window.push({
        n,
        id: String(e.id),
        e: {
          at: e.at,
          outcome: e.outcome,
          ...(typeof e.kind === "string" ? { kind: e.kind } : {}),
          ...(typeof e.version === "number" ? { version: e.version } : {}),
          ...(why ? { why } : {}),
          ...(typeof e.route === "string" && WHY_CODE.test(e.route)
            ? { route: e.route }
            : {}),
          ...(folded > 1 ? { count: folded } : {}),
        },
      });
      if (window.length > limit) {
        window.shift();
        more = true;
      }
    }
  } catch {
    return { events: [], counts: {} };
  }
  const page = window.reverse();
  return {
    events: page.map((w) => w.e),
    counts,
    ...(more ? { next: String(page[page.length - 1]!.n) } : {}),
  };
}
