import type { BoxCap } from "./boxes.js";
import { BOX_NAME_RE } from "./boxes.js";
import { isRepoName } from "../projects/repo-name.js";

export interface RunnerEntry {
  repo: string;
  labels: string[];
  routing_variable: string;
  box: string;
  slots: number;
  heavy: boolean;
  owner: string;
}

export const RUNNER_ENTRY_LIMITS = {
  slots: { min: 1, max: 64 },
  labels: { min: 1, max: 20 },
} as const;

const LABEL_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const VAR_RE = /^[A-Za-z_][A-Za-z0-9_]{0,99}$/;
// eslint-disable-next-line no-control-regex
const OWNER_RE = /^[^\u0000-\u001f\u007f]{1,64}$/;

export const entryKey = (e: { repo: string; box: string }) =>
  `${e.repo.toLowerCase()}@${e.box}`;

export function checkRunnerEntry(
  v: unknown,
): { ok: true; entry: RunnerEntry } | { ok: false; error: string } {
  if (!v || typeof v !== "object" || Array.isArray(v))
    return { ok: false, error: "a runner entry is an object" };
  const o = v as Record<string, unknown>;
  const s = (k: string) => (typeof o[k] === "string" ? o[k].trim() : "");
  const repo = s("repo");
  if (!isRepoName(repo)) return { ok: false, error: "repo is owner/name" };
  const box = s("box");
  if (!BOX_NAME_RE.test(box))
    return { ok: false, error: `${repo}: box is a test box's name` };
  const rawLabels =
    typeof o.labels === "string"
      ? o.labels.split(",")
      : Array.isArray(o.labels)
        ? o.labels
        : [];
  const labels: string[] = [];
  for (const l of rawLabels) {
    const x = typeof l === "string" ? l.trim() : "";
    if (!x) continue;
    if (!LABEL_RE.test(x))
      return {
        ok: false,
        error: `${repo}: a label is letters, digits, dot, dash or underscore (at most 64)`,
      };
    if (!labels.includes(x)) labels.push(x);
  }
  const L = RUNNER_ENTRY_LIMITS.labels;
  if (labels.length < L.min || labels.length > L.max)
    return {
      ok: false,
      error: `${repo}: give ${L.min} to ${L.max} runner labels (the job's runs-on)`,
    };
  const routing_variable = s("routing_variable");
  if (!VAR_RE.test(routing_variable) || /^GITHUB_/i.test(routing_variable))
    return {
      ok: false,
      error: `${repo}: routing_variable is a repo variable's name (letters, digits, underscore; not GITHUB_…)`,
    };
  let slots = 1;
  if (o.slots !== undefined && o.slots !== null) {
    const n = o.slots;
    const l = RUNNER_ENTRY_LIMITS.slots;
    if (typeof n !== "number" || !Number.isInteger(n) || n < l.min || n > l.max)
      return {
        ok: false,
        error: `${repo}: slots is a whole number from ${l.min} to ${l.max}`,
      };
    slots = n;
  }
  let heavy = true;
  if (o.heavy !== undefined && o.heavy !== null) {
    if (typeof o.heavy !== "boolean")
      return { ok: false, error: `${repo}: heavy is true or false` };
    heavy = o.heavy;
  }
  const owner = s("owner");
  if (!OWNER_RE.test(owner))
    return {
      ok: false,
      error: `${repo}: owner says who answers for it (one line, at most 64)`,
    };
  return {
    ok: true,
    entry: { repo, labels, routing_variable, box, slots, heavy, owner },
  };
}

export function runnerEntriesOf(raw: unknown): RunnerEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: RunnerEntry[] = [];
  const seen = new Set<string>();
  for (const v of raw) {
    const c = checkRunnerEntry(v);
    if (!c.ok || seen.has(entryKey(c.entry))) continue;
    seen.add(entryKey(c.entry));
    out.push(c.entry);
  }
  return out;
}

export interface QueuedJob {
  id: string;
  repo: string;
  labels: string[];
}

export interface RunningJob {
  repo: string;
  box: string;
  heavy: boolean;
}

export interface PlanBox extends BoxCap {
  used: number;
}

export type PlanWait =
  | "no_entry"
  | "box_closed"
  | "full";

export interface RunnerPlan {
  start: { job: string; box: string; repo: string; heavy: boolean }[];
  wait: { job: string; why: PlanWait }[];
}

export function entriesFor(job: QueuedJob, entries: RunnerEntry[]) {
  const repo = job.repo.toLowerCase();
  return entries.filter(
    (e) =>
      e.repo.toLowerCase() === repo &&
      job.labels.every((l) => e.labels.includes(l)),
  );
}

export function planRunners(
  jobs: QueuedJob[],
  boxes: PlanBox[],
  running: RunningJob[],
  entries: RunnerEntry[],
): RunnerPlan {
  const plan: RunnerPlan = { start: [], wait: [] };
  const used = new Map(boxes.map((b) => [b.name, b.used]));
  const perEntry = new Map<string, number>();
  for (const r of running) {
    const k = entryKey(r);
    perEntry.set(k, (perEntry.get(k) ?? 0) + 1);
  }
  for (const job of jobs) {
    const mine = entriesFor(job, entries);
    if (!mine.length) {
      plan.wait.push({ job: job.id, why: "no_entry" });
      continue;
    }
    let anyOpen = false;
    const e = mine.find((x) => {
      const b = boxes.find((y) => y.name === x.box);
      if (!b || !b.open) return false;
      anyOpen = true;
      if ((perEntry.get(entryKey(x)) ?? 0) >= x.slots) return false;
      return !x.heavy || (used.get(b.name) ?? 0) < b.slots;
    });
    if (!e) {
      plan.wait.push({ job: job.id, why: anyOpen ? "full" : "box_closed" });
      continue;
    }
    perEntry.set(entryKey(e), (perEntry.get(entryKey(e)) ?? 0) + 1);
    if (e.heavy) used.set(e.box, (used.get(e.box) ?? 0) + 1);
    plan.start.push({ job: job.id, box: e.box, repo: e.repo, heavy: e.heavy });
  }
  return plan;
}
