import type { LatestByEnv, ResultState } from "./changes.js";
import type { VerifyModule } from "./config.js";
import type { ClauseRecord, ClauseResult } from "./imports.js";
import type { ModuleRecord, RunActor, RunRecord } from "./records.js";

export type EnvAnswer = "failed" | "nothing" | "notrun" | "partly" | "ready";

export const ANSWER_ORDER: readonly EnvAnswer[] = [
  "failed",
  "nothing",
  "notrun",
  "partly",
  "ready",
];

export interface RunSummary {
  runId: string;
  endedAt: string;
  verdict: RunRecord["verdict"];
  scope: string;
  startedBy?: RunActor;
  allowedBy?: RunActor;
  commit?: string | null;
  checks: number;
  tag?: string;
  startedAt?: string;
}

export interface ClauseItem {
  check: string;
  clause: string;
  result: ClauseResult;
  note?: string;
}

export interface EnvOverview {
  env: string;
  answer: EnvAnswer;
  nothing?: "none-here" | "nothing-ran";
  counts: {
    passed: number;
    failed: number;
    error: number;
    blocked: number;
    notrun: number;
    total: number;
  };
  run?: RunSummary;
  failures: {
    module: string;
    state: "failed" | "error";
    message?: string;
    runId?: string;
    report: boolean;
  }[];
  blocked: { module: string; blockedBy: string }[];
  imported?: true;
  clauses?: {
    passed: number;
    failed: number;
    error: number;
    needsPerson: number;
    cantRun: number;
    total: number;
  };
  clauseFailures?: ClauseItem[];
  needsPerson?: ClauseItem[];
  cantRun?: ClauseItem[];
  gateChecks?: {
    module: string;
    state: ModuleRecord["state"];
    clauses: ClauseRecord[];
  }[];
}

export type CheckState = ResultState | "none" | "off";

export interface CheckRow {
  module: string;
  layer: string;
  kind: string;
  dependsOn: string[];
  states: Record<string, CheckState>;
}

export interface ActivityItem {
  runId: string;
  env: string;
  verdict: RunRecord["verdict"];
  startedAt: string;
  endedAt: string;
  startedBy?: RunActor;
  allowedBy?: RunActor;
  checks: number;
}

export interface VerifyOverview {
  project: string;
  envOrder: string[];
  activity: ActivityItem[];
  modules: number;
  envs: EnvOverview[];
  checks: CheckRow[];
}

export interface OverviewInput {
  project: string;
  envs: readonly string[];
  modules: readonly VerifyModule[];
  layers: Record<string, string[]>;
  latest: LatestByEnv;
  runs: readonly RunRecord[];
  imported?: readonly string[];
}

const ACTIVITY_RUNS = 8;

const runsHere = (m: VerifyModule, env: string) =>
  m.environments === "all" || m.environments.includes(env);

function summary(r: RunRecord): RunSummary {
  return {
    runId: r.runId,
    endedAt: r.endedAt,
    verdict: r.verdict,
    scope: r.scope,
    ...(r.startedBy ? { startedBy: r.startedBy } : {}),
    ...(r.allowedBy ? { allowedBy: r.allowedBy } : {}),
    ...(r.commit !== undefined ? { commit: r.commit } : {}),
    checks: r.modules.length,
    ...(r.source === "import" ? { tag: r.runId, startedAt: r.startedAt } : {}),
  };
}

function importedOverview(i: OverviewInput, env: string): EnvOverview {
  const last = i.runs.find((r) => r.env === env && r.source === "import");
  const counts = {
    passed: 0,
    failed: 0,
    error: 0,
    blocked: 0,
    notrun: 0,
    total: last?.modules.length ?? 0,
  };
  const clauses = {
    passed: 0,
    failed: 0,
    error: 0,
    needsPerson: 0,
    cantRun: 0,
    total: 0,
  };
  const clauseFailures: ClauseItem[] = [];
  const needsPerson: ClauseItem[] = [];
  const cantRun: ClauseItem[] = [];
  const failures: EnvOverview["failures"] = [];
  for (const m of last?.modules ?? []) {
    if (m.state in counts) counts[m.state as keyof typeof counts]++;
    if (m.state === "failed" || m.state === "error")
      failures.push({
        module: m.name,
        state: m.state,
        ...(m.message ? { message: m.message } : {}),
        runId: last!.runId,
        report: false,
      });
    for (const c of m.clauses ?? []) {
      clauses.total++;
      const item = (x: ClauseRecord): ClauseItem => ({
        check: m.name,
        clause: x.clause,
        result: x.result,
        ...(x.note ? { note: x.note } : {}),
      });
      if (c.result === "passed") clauses.passed++;
      else if (c.result === "failed" || c.result === "error") {
        clauses[c.result]++;
        clauseFailures.push(item(c));
      } else if (c.result === "needs-person") {
        clauses.needsPerson++;
        needsPerson.push(item(c));
      } else {
        clauses.cantRun++;
        cantRun.push(item(c));
      }
    }
  }
  const answer: EnvAnswer = !last
    ? "notrun"
    : clauses.failed + clauses.error
      ? "failed"
      : clauses.passed
        ? "ready"
        : "nothing";
  return {
    env,
    answer,
    ...(answer === "nothing" ? { nothing: "nothing-ran" as const } : {}),
    counts,
    ...(last ? { run: summary(last) } : {}),
    failures,
    blocked: [],
    imported: true,
    clauses,
    clauseFailures,
    needsPerson,
    cantRun,
    gateChecks: (last?.modules ?? []).map((m) => ({
      module: m.name,
      state: m.state,
      clauses: m.clauses ?? [],
    })),
  };
}

function importedChecks(i: OverviewInput): ModuleRecord[][] {
  return (i.imported ?? []).map(
    (env) =>
      i.runs.find((r) => r.env === env && r.source === "import")?.modules ?? [],
  );
}

function envOverview(i: OverviewInput, env: string): EnvOverview {
  const here = i.modules.filter((m) => runsHere(m, env));
  const latest = i.latest[env] ?? {};
  const lastRun = i.runs.find((r) => r.env === env);
  const runById = new Map(i.runs.map((r) => [r.runId, r]));
  const counts = {
    passed: 0,
    failed: 0,
    error: 0,
    blocked: 0,
    notrun: 0,
    total: here.length,
  };
  const failures: EnvOverview["failures"] = [];
  const blocked: EnvOverview["blocked"] = [];
  for (const m of here) {
    const res = latest[m.id];
    if (!res) {
      counts.notrun++;
      continue;
    }
    counts[res.state]++;
    const rec = res.runId
      ? runById.get(res.runId)?.modules.find((x) => x.id === m.id)
      : undefined;
    if (res.state === "failed" || res.state === "error")
      failures.push({
        module: m.name,
        state: res.state,
        ...(rec?.message ? { message: rec.message } : {}),
        ...(res.runId ? { runId: res.runId } : {}),
        report: !!rec?.tail?.length,
      });
    else if (res.state === "blocked")
      blocked.push({ module: m.name, blockedBy: rec?.blockedBy ?? "" });
  }
  const bad = counts.failed + counts.error + counts.blocked;
  let answer: EnvAnswer;
  let nothing: EnvOverview["nothing"];
  if (!here.length) {
    answer = "nothing";
    nothing = "none-here";
  } else if (bad) answer = "failed";
  else if (!counts.passed) {
    if (lastRun?.verdict === "nothing ran") {
      answer = "nothing";
      nothing = "nothing-ran";
    } else answer = "notrun";
  } else answer = counts.notrun ? "partly" : "ready";
  return {
    env,
    answer,
    ...(nothing ? { nothing } : {}),
    counts,
    ...(lastRun ? { run: summary(lastRun) } : {}),
    failures,
    blocked,
  };
}

export function verifyOverview(i: OverviewInput): VerifyOverview {
  const imported = new Set(i.imported ?? []);
  const envs = i.envs
    .map((e, n) => ({
      o: imported.has(e) ? importedOverview(i, e) : envOverview(i, e),
      n,
    }))
    .sort(
      (a, b) =>
        ANSWER_ORDER.indexOf(a.o.answer) - ANSWER_ORDER.indexOf(b.o.answer) ||
        a.n - b.n,
    )
    .map((x) => x.o);
  const checks = i.modules.map(
    (m): CheckRow => ({
      module: m.name,
      layer: m.layer,
      kind: m.kind,
      dependsOn: i.layers[m.layer] ?? [],
      states: Object.fromEntries(
        i.envs.map((e): [string, CheckState] => [
          e,
          !imported.has(e) && runsHere(m, e)
            ? (i.latest[e]?.[m.id]?.state ?? "none")
            : "off",
        ]),
      ),
    }),
  );
  const seen = new Set(i.modules.map((m) => m.id));
  const importedEnvs = i.imported ?? [];
  importedChecks(i).forEach((mods, n) => {
    for (const m of mods) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      checks.push({
        module: m.name,
        layer: m.layer,
        kind: m.kind,
        dependsOn: [],
        states: Object.fromEntries(
          i.envs.map((e): [string, CheckState] => {
            const k = importedEnvs.indexOf(e);
            if (k < 0) return [e, "off"];
            const here = (k === n ? mods : (importedChecks(i)[k] ?? [])).find(
              (x) => x.id === m.id,
            );
            return [e, here ? here.state : "none"];
          }),
        ),
      });
    }
  });
  const activity = i.runs.slice(0, ACTIVITY_RUNS).map(
    (r): ActivityItem => ({
      runId: r.runId,
      env: r.env,
      verdict: r.verdict,
      startedAt: r.startedAt,
      endedAt: r.endedAt,
      ...(r.startedBy ? { startedBy: r.startedBy } : {}),
      ...(r.allowedBy ? { allowedBy: r.allowedBy } : {}),
      checks: r.modules.length,
    }),
  );
  return {
    project: i.project,
    envOrder: [...i.envs],
    activity,
    modules: i.modules.length,
    envs,
    checks,
  };
}
