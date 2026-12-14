import { spawn } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { NOTHING_RAN_EXIT } from "../run-outcome.js";
import {
  readLatest,
  writeLatest,
  type LatestResult,
  type ResultState,
} from "./changes.js";
import type { VerifyModule } from "./config.js";
import type { VerifyPlan } from "./plan.js";
import { writeRunRecord, type ModuleRecord, type RunActor } from "./records.js";
import {
  guardProbe,
  methodRules,
  type MethodRules,
  type RequestLog,
} from "./guard.js";
import { commandEnv } from "../../shared/process/login-env.js";

export type ModuleState = ResultState;
export type Verdict = "passed" | "failed" | "nothing ran";

export const VERDICT_EXIT: Readonly<Record<Verdict, number>> = {
  passed: 0,
  failed: 1,
  "nothing ran": NOTHING_RAN_EXIT,
};

export interface ModuleRun {
  id: string;
  name: string;
  repo: string;
  layer: string;
  kind: string;
  mark: string;
  state: ModuleState;
  blockedBy?: string;
  exitCode?: number | null;
  message?: string;
  ms: number;
  requests?: RequestLog[];
}

export interface RunResult {
  ok: true;
  runId: string;
  project: string;
  env: string;
  scope: string;
  verdict: Verdict;
  exitCode: number;
  reason?: VerifyPlan["reason"];
  modules: ModuleRun[];
  latest: Record<string, LatestResult>;
}

export interface CmdContext {
  env: string;
  runId: string;
  resultsDir: string;
}

export interface RunDeps {
  stateDir: string;
  head: (repoPath: string) => string | null;
  runCmd: (
    m: VerifyModule,
    ctx: CmdContext,
  ) => Promise<{ exitCode: number | null; lines?: string[] }>;
  probe: (url: string, method?: string) => Promise<number>;
  methods?: MethodRules;
  smokeMethod?: string;
  runId?: () => string;
  now?: () => Date;
  by?: { startedBy?: RunActor; allowedBy?: RunActor };
  schedule?: string;
}

export function verdictOf(states: readonly ModuleState[]): Verdict {
  if (states.some((s) => s !== "passed")) return "failed";
  return states.length ? "passed" : "nothing ran";
}

function dependsOn(layers: Record<string, string[]>, l: string): string[] {
  const out: string[] = [];
  const walk = (x: string) => {
    for (const d of layers[x] ?? [])
      if (!out.includes(d)) {
        out.push(d);
        walk(d);
      }
  };
  walk(l);
  return out;
}

async function smoke(
  m: VerifyModule,
  env: string,
  probe: RunDeps["probe"],
  method = "GET",
): Promise<Pick<ModuleRun, "state" | "message">> {
  for (const url of m.healthUrls[env] ?? []) {
    let status: number;
    try {
      status = await probe(url, method);
    } catch (e) {
      return {
        state: "failed",
        message: `${method} ${url}: ${(e as Error).message}`,
      };
    }
    if (status <= 0 || status >= 400)
      return {
        state: "failed",
        message: `${method} ${url} returned ${status}`,
      };
  }
  return { state: "passed" };
}

const newRunId = () =>
  `${new Date()
    .toISOString()
    .replace(/[-:.TZ]/g, "")
    .slice(0, 14)}-${Math.random().toString(36).slice(2, 8)}`;

export async function runPlan(
  plan: VerifyPlan,
  d: RunDeps,
): Promise<RunResult> {
  const runId = (d.runId ?? newRunId)();
  const now = d.now ?? (() => new Date());
  const startedAt = now().toISOString();
  const keep = (
    r: RunResult,
    tails: Map<string, string[]>,
    commit?: string | null,
  ): RunResult => {
    writeRunRecord(d.stateDir, {
      runId,
      project: r.project,
      env: r.env,
      scope: r.scope,
      verdict: r.verdict,
      exitCode: r.exitCode,
      ...(r.reason ? { reason: r.reason } : {}),
      startedAt,
      endedAt: now().toISOString(),
      ...(d.by?.startedBy ? { startedBy: d.by.startedBy } : {}),
      ...(d.by?.allowedBy ? { allowedBy: d.by.allowedBy } : {}),
      ...(plan.trigger ? { trigger: plan.trigger } : {}),
      ...(d.schedule ? { schedule: d.schedule } : {}),
      ...(commit !== undefined ? { commit } : {}),
      modules: r.modules.map((m): ModuleRecord => {
        const tail = tails.get(m.id);
        return tail?.length ? { ...m, tail } : m;
      }),
    });
    return r;
  };
  const base = {
    ok: true as const,
    runId,
    project: plan.project,
    env: plan.env,
    scope: plan.scope,
  };
  if (plan.nothingToRun)
    return keep(
      {
        ...base,
        verdict: "nothing ran",
        exitCode: NOTHING_RAN_EXIT,
        ...(plan.reason ? { reason: plan.reason } : {}),
        modules: [],
        latest: readLatest(d.stateDir, plan.project)[plan.env] ?? {},
      },
      new Map(),
    );
  const tails = new Map<string, string[]>();
  const smokeFailed = new Set<string>();
  const badLayers = new Set<string>();
  const out: ModuleRun[] = [];
  for (const m of plan.modules) {
    const started = Date.now();
    const row = {
      id: m.id,
      name: m.name,
      repo: m.repo,
      layer: m.layer,
      kind: m.kind,
      mark: m.mark,
    };
    const blocker =
      m.kind !== "smoke" && smokeFailed.has(m.layer)
        ? "smoke"
        : dependsOn(plan.layers, m.layer).find((l) => badLayers.has(l));
    let r: Omit<ModuleRun, keyof typeof row | "ms">;
    if (blocker) r = { state: "blocked", blockedBy: blocker };
    else if (m.adapter === "smoke") {
      const rules =
        d.methods ?? (plan.readOnly ? methodRules(undefined, plan.env) : null);
      if (rules) {
        const log: RequestLog[] = [];
        r = {
          ...(await smoke(
            m,
            plan.env,
            guardProbe(d.probe, rules, log),
            d.smokeMethod,
          )),
          requests: log,
        };
      } else r = await smoke(m, plan.env, d.probe, d.smokeMethod);
    } else {
      const resultsDir = path.join(
        d.stateDir,
        "verify",
        plan.project,
        "runs",
        runId,
        m.id.replace(/[^A-Za-z0-9._-]+/g, "_"),
      );
      try {
        fs.mkdirSync(resultsDir, { recursive: true });
        const x = await d.runCmd(m, { env: plan.env, runId, resultsDir });
        const last = x.lines?.filter((l) => l.trim()).at(-1);
        if (x.lines?.length) tails.set(m.id, x.lines.slice(-KEEP_LINES));
        r =
          x.exitCode === 0
            ? { state: "passed", exitCode: 0 }
            : x.exitCode === null
              ? { state: "error", exitCode: null, message: last ?? "stopped" }
              : {
                  state: "failed",
                  exitCode: x.exitCode,
                  ...(last ? { message: last } : {}),
                };
      } catch (e) {
        r = { state: "error", message: (e as Error).message };
      }
    }
    if (r.state !== "passed") {
      badLayers.add(m.layer);
      if (m.kind === "smoke") smokeFailed.add(m.layer);
    }
    out.push({ ...row, ...r, ms: Date.now() - started });
  }
  const at = now().toISOString();
  const byModule = new Map(plan.modules.map((m) => [m.id, m]));
  const heads = new Map<string, string | null>();
  const headOf = (p: string) => {
    if (!heads.has(p)) heads.set(p, d.head(p));
    return heads.get(p) ?? null;
  };
  writeLatest(
    d.stateDir,
    plan.project,
    plan.env,
    Object.fromEntries(
      out.map((r) => [
        r.id,
        {
          commit: headOf(byModule.get(r.id)!.repoPath),
          state: r.state,
          at,
          runId,
        },
      ]),
    ),
  );
  const verdict = verdictOf(out.map((r) => r.state));
  const first = plan.modules[0];
  return keep(
    {
      ...base,
      verdict,
      exitCode: VERDICT_EXIT[verdict],
      modules: out,
      latest: readLatest(d.stateDir, plan.project)[plan.env] ?? {},
    },
    tails,
    first ? headOf(first.repoPath) : null,
  );
}

const KEEP_LINES = 20;

export function spawnCmd(
  m: VerifyModule,
  ctx: CmdContext,
): Promise<{ exitCode: number | null; lines: string[] }> {
  return new Promise((resolve, reject) => {
    const child = spawn("sh", ["-c", m.cmd ?? "false"], {
      cwd: m.repoPath,
      env: {
        ...commandEnv(),
        DEN_ENV: ctx.env,
        DEN_RUN_ID: ctx.runId,
        DEN_RESULTS_DIR: ctx.resultsDir,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let tail = "";
    const keep = (b: Buffer) => {
      tail = (tail + b.toString("utf-8"))
        .split("\n")
        .slice(-KEEP_LINES)
        .join("\n");
    };
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    child.on("error", reject);
    child.on("close", (code) =>
      resolve({ exitCode: code, lines: tail.split("\n") }),
    );
  });
}

export async function httpProbe(url: string, method = "GET"): Promise<number> {
  const res = await fetch(url, { method, redirect: "manual" });
  await res.body?.cancel();
  return res.status;
}
