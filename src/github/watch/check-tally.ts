export interface CheckCounts {
  pass: number;
  fail: number;
  skip: number;
  pending: number;
  cancel?: number;
}

const PASS = new Set(["success"]);
const SKIP = new Set(["skipped", "neutral"]);
const CANCEL = new Set(["cancelled"]);

export const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
export const asNum = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined;
export const asStr = (v: unknown): string =>
  typeof v === "string" ? v : v === null || v === undefined ? "" : String(v);

export function tally(cs: Record<string, unknown>[]): {
  counts: CheckCounts;
  failed: { name: string; url: string }[];
  cancelled: { name: string; url: string }[];
} {
  const counts: CheckCounts = { pass: 0, fail: 0, skip: 0, pending: 0 };
  const failed: { name: string; url: string }[] = [];
  const cancelled: { name: string; url: string }[] = [];
  const named = (c: Record<string, unknown>) => ({
    name: asStr(c.name) || `check ${asNum(c.id) ?? "?"}`,
    url: asStr(c.html_url) || asStr(c.details_url),
  });
  for (const c of cs) {
    const concl = asStr(c.conclusion);
    if (c.status !== "completed") counts.pending++;
    else if (PASS.has(concl)) counts.pass++;
    else if (SKIP.has(concl) || !concl) counts.skip++;
    else if (CANCEL.has(concl)) {
      counts.cancel = (counts.cancel ?? 0) + 1;
      cancelled.push(named(c));
    } else {
      counts.fail++;
      failed.push(named(c));
    }
  }
  return { counts, failed, cancelled };
}

export function latest(
  cs: Record<string, unknown>[],
  suites: Record<string, number>,
): Record<string, unknown>[] {
  const at = (c: Record<string, unknown>) => Date.parse(asStr(c.started_at));
  const newer = (a: Record<string, unknown>, b: Record<string, unknown>) => {
    const ta = at(a);
    const tb = at(b);
    if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta > tb;
    return (asNum(a.id) ?? 0) > (asNum(b.id) ?? 0);
  };
  const by = new Map<string, Record<string, unknown>>();
  for (const c of cs) {
    const key = checkKey(c, suites);
    const had = by.get(key);
    if (!had || newer(c, had)) by.set(key, c);
  }
  return [...by.values()];
}

export const suiteOf = (c: Record<string, unknown>) =>
  isObj(c.check_suite) ? asNum(c.check_suite.id) : undefined;

function checkKey(
  c: Record<string, unknown>,
  suites: Record<string, number>,
): string {
  const sid = suiteOf(c);
  const wf = sid === undefined ? undefined : suites[String(sid)];
  if (wf !== undefined) return `wf:${wf}|${asStr(c.name)}`;
  const app = isObj(c.app) ? (asNum(c.app.id) ?? asStr(c.app.slug)) : "";
  return `app:${app}|${sid ?? `id:${asNum(c.id)}`}|${asStr(c.name)}`;
}

export function unplaced(
  cs: Record<string, unknown>[],
  suites: Record<string, number>,
): number[] {
  const by = new Map<string, Set<number>>();
  const out = new Set<number>();
  for (const c of cs) {
    const sid = suiteOf(c);
    if (sid === undefined) continue;
    const n = asStr(c.name);
    by.set(n, (by.get(n) ?? new Set()).add(sid));
    const done = asStr(c.status) === "completed";
    const bad =
      done && !PASS.has(asStr(c.conclusion)) && !SKIP.has(asStr(c.conclusion));
    if (bad && suites[String(sid)] === undefined) out.add(sid);
  }
  for (const ids of by.values())
    if (ids.size > 1)
      for (const id of ids) if (suites[String(id)] === undefined) out.add(id);
  return [...out].sort((a, b) => a - b);
}

export function summary(
  counts: CheckCounts,
  failed: { name: string; url: string }[],
  cancelled: { name: string; url: string }[],
  runs: { name: string; id: number; conclusion: string }[] = [],
): { sum: string; lists: string } {
  const sum =
    `${counts.pass} passed, ${counts.fail} failed, ${counts.skip} skipped` +
    (counts.cancel ? `, ${counts.cancel} cancelled` : "");
  const list = (l: { name: string; url: string }[]) =>
    l.map((f) => `${f.name} (${f.url})`).join("; ");
  const lists =
    (failed.length ? ` Failed: ${list(failed)}.` : "") +
      (cancelled.length ? ` Cancelled, not passed: ${list(cancelled)}.` : "") +
      (runs.length
        ? ` Workflow runs that did not succeed: ${runs.map((r) => `${r.name} (run ${r.id}, ${r.conclusion})`).join("; ")}.`
        : "") || " All passed.";
  return { sum, lists };
}

const RUN_OK = new Set(["success", "skipped", "neutral"]);

export function unsuccessful(
  runs: Record<string, unknown>[],
): { name: string; id: number; conclusion: string }[] {
  const out: { name: string; id: number; conclusion: string }[] = [];
  for (const r of runs) {
    const conclusion = asStr(r.conclusion);
    const id = asNum(r.id);
    if (asStr(r.status) !== "completed" || !conclusion || id === undefined)
      continue;
    if (RUN_OK.has(conclusion)) continue;
    out.push({ name: asStr(r.name) || `run ${id}`, id, conclusion });
  }
  return out;
}

const PR_EVENTS = new Set([
  "pull_request",
  "pull_request_target",
  "merge_group",
]);

function forAnotherPr(r: Record<string, unknown>, pr: number): boolean {
  const prs = Array.isArray(r.pull_requests) ? r.pull_requests : [];
  return prs.length > 0 && !prs.some((p) => isObj(p) && asNum(p.number) === pr);
}

function runNewer(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
): boolean {
  const ta = Date.parse(asStr(a.created_at));
  const tb = Date.parse(asStr(b.created_at));
  if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta > tb;
  return (asNum(a.id) ?? 0) > (asNum(b.id) ?? 0);
}
export const QUEUED = new Set(["queued", "waiting", "pending", "requested"]);

export function ownNewest(
  w: { number: number; dropSuites?: number[] },
  onHead: Record<string, unknown>[],
): Record<string, unknown>[] {
  const newest = new Map<string, Record<string, unknown>>();
  const drop = new Set(w.dropSuites ?? []);
  for (const r of onHead) {
    const ev = asStr(r.event);
    if ((ev && !PR_EVENTS.has(ev)) || forAnotherPr(r, w.number)) {
      const sid = asNum(r.check_suite_id);
      if (sid !== undefined) drop.add(sid);
      continue;
    }
    const key = String(asNum(r.workflow_id) ?? `run:${asNum(r.id)}`);
    const had = newest.get(key);
    if (!had || runNewer(r, had)) newest.set(key, r);
  }
  const kept = [...newest.values()];
  const keptSuites = new Set(kept.map((r) => asNum(r.check_suite_id)));
  for (const r of onHead) {
    const sid = asNum(r.check_suite_id);
    if (sid !== undefined && !keptSuites.has(sid)) drop.add(sid);
  }
  for (const sid of keptSuites) if (sid !== undefined) drop.delete(sid);
  w.dropSuites = drop.size ? [...drop].sort((a, b) => a - b) : undefined;
  return kept;
}
