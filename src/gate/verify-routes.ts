import type * as http from "http";
import {
  moduleChanges,
  readLatest,
  realGit,
  type GitProbe,
} from "./verify/changes.js";
import {
  readVerifyModules,
  type ManifestLike,
  type VerifyModule,
} from "./verify/config.js";
import {
  MARK_WORDS,
  VERIFY_SCOPES,
  planVerify,
  type CantRunModule,
  type VerifyPlan,
  type VerifyScope,
} from "./verify/plan.js";
import {
  httpProbe,
  runPlan,
  spawnCmd,
  type RunDeps,
  type RunResult,
} from "./verify/run.js";
import { verifyOverview } from "./verify/overview.js";
import { readImportSettings } from "./verify/imports.js";
import {
  recentRuns,
  readRunRecord,
  type RunActor,
} from "./verify/records.js";
import type { DetailKey, HeldOpCheck } from "../agents/agent-ops.js";
import type { AskedBy } from "../approvals/approvals.js";
import { recordAction } from "../logs-audit/audit.js";
import { readBody, readBodyCapped, sendJson } from "../ui/server/http-helpers.js";
import {
  importVerifyRun,
  removeImportedVerifyRun,
} from "./verify/import-run.js";
import { product } from "../shared/product.js";
import {
  agentPrincipalOf,
  auditActorOf,
  principalOf,
} from "../sign-in/request-guard.js";

export interface VerifyServerDeps {
  stateDir: () => string;
  projectExists: (project: string) => boolean;
  focusedProject: () => string | null;
  repos: (project: string) => {
    repo: string;
    repoPath: string;
    manifest: ManifestLike;
  }[];
  environments?: () => readonly string[];
  git?: GitProbe;
  runCmd?: RunDeps["runCmd"];
  probe?: RunDeps["probe"];
  verifyConfig?: () => unknown;
}

function importedEnvs(d: VerifyServerDeps): { envs: string[]; error?: string } {
  let listed: string[];
  try {
    listed = readImportSettings(d.verifyConfig?.()).environments;
  } catch (e) {
    return { envs: [], error: (e as Error).message };
  }
  const org = d.environments?.() ?? ["local"];
  const taken = listed.filter((e) => org.includes(e));
  const envs = listed.filter((e) => !org.includes(e));
  return taken.length
    ? {
        envs,
        error: taken
          .map(
            (e) =>
              `"${e}" is one of Den's own environments: verify.environments can't name it`,
          )
          .join("; "),
      }
    : { envs };
}

const RECENT_RUNS = 50;

export interface VerifyRunArgs {
  project: string;
  env: string;
  scope: VerifyScope;
  modules: string[];
}

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export type Who = { agent?: string; project?: string };
type PlanOf =
  | { ok: true; plan: VerifyPlan; modules: VerifyModule[] }
  | { ok: false; error: string };

type ProjectOf = { ok: true; project: string } | { ok: false; error: string };

export function projectOf(
  d: VerifyServerDeps,
  raw: unknown,
  who: Who,
): ProjectOf {
  const no = (error: string): ProjectOf => ({ ok: false, error });
  if (raw !== undefined && typeof raw !== "string")
    return no("project must be text");
  const given = typeof raw === "string" ? raw.trim() : "";
  if (who.project && given && given !== who.project)
    return no(
      `${who.agent ?? "this agent"} works in project ${who.project}: it plans and runs Verify there only, not in project ${given}`,
    );
  const project = who.project ?? (given || d.focusedProject() || "");
  if (!project) return no("name the project");
  if (!NAME_RE.test(project) || !d.projectExists(project))
    return no(`there is no project "${project}"`);
  return { ok: true, project };
}

type ModulesOf =
  | { ok: true; modules: VerifyModule[]; layers: Record<string, string[]> }
  | { ok: false; error: string };

export function modulesOf(d: VerifyServerDeps, project: string): ModulesOf {
  const envs = d.environments?.();
  const modules: VerifyModule[] = [];
  const layers: Record<string, string[]> = {};
  for (const r of d.repos(project)) {
    const got = readVerifyModules(r, envs);
    if (got.errors.length)
      return {
        ok: false,
        error: `${r.repo}'s verify: block has errors: ${got.errors
          .slice(0, 3)
          .map((e) => `${e.path}: ${e.message}`)
          .join("; ")}`,
      };
    modules.push(...got.modules);
    for (const [l, deps] of Object.entries(got.layers))
      layers[l] = [...new Set([...(layers[l] ?? []), ...deps])];
  }
  return { ok: true, modules, layers };
}

export function verifyPlanOf(
  d: VerifyServerDeps,
  raw: Record<string, unknown>,
  who: Who = {},
  opts: { trigger?: "schedule" } = {},
): PlanOf {
  const no = (error: string): PlanOf => ({ ok: false, error });
  const p = projectOf(d, raw.project, who);
  if (!p.ok) return p;
  const project = p.project;
  const env = raw.env === undefined ? "local" : raw.env;
  if (typeof env !== "string" || !NAME_RE.test(env))
    return no("env is an environment's name, like local or staging");
  const imported = importedEnvs(d).envs;
  if (imported.includes(env))
    return no(
      `"${env}" is an imported environment: Den runs nothing there; its results come from \`verify import\``,
    );
  const envs = d.environments?.();
  if (envs && !envs.includes(env))
    return no(
      `there is no environment "${env}" (environments: ${envs.join(", ")})`,
    );
  const scope = raw.scope === undefined ? "changed" : raw.scope;
  if (!VERIFY_SCOPES.includes(scope as VerifyScope))
    return no(`scope is ${VERIFY_SCOPES.join(" or ")}`);
  let chosen: string[] | undefined;
  if (raw.modules !== undefined) {
    if (
      !Array.isArray(raw.modules) ||
      !raw.modules.length ||
      raw.modules.some((m) => typeof m !== "string")
    )
      return no("modules is a list of module names, like web/checkout");
    chosen = raw.modules as string[];
  }
  const mods = modulesOf(d, project);
  if (!mods.ok) return mods;
  const { modules, layers } = mods;
  const latest = readLatest(d.stateDir(), project)[env] ?? {};
  try {
    const plan = planVerify({
      project,
      env,
      scope: scope as VerifyScope,
      ...(chosen ? { chosen } : {}),
      modules,
      layers,
      changes: moduleChanges(modules, latest, d.git ?? realGit),
      ...(opts.trigger ? { trigger: opts.trigger } : {}),
    });
    return { ok: true, plan, modules };
  } catch (e) {
    return no((e as Error).message);
  }
}

function cantLine(c: CantRunModule, env: string): [string, DetailKey] {
  const envs = c.environments === "all" ? "all" : c.environments.join(", ");
  switch (c.reason) {
    case "environment":
      return [
        `${c.name} can't run here: it runs on ${envs} only.`,
        { key: "ap.vr.cant.environment", vars: { module: c.name, envs } },
      ];
    case "production":
      return [
        `${c.name} can't run on production yet: opting in to production comes in a later Den.`,
        { key: "ap.vr.cant.production", vars: { module: c.name } },
      ];
    case "production-declared":
      return [
        `${c.name} is left out of a scheduled production run: Den can't keep a command read-only, so only smoke checks and code scans run there.`,
        { key: "ap.vr.cant.production-declared", vars: { module: c.name } },
      ];
    case "adapter-later":
      return [
        `${c.name} can't run yet: its adapter (${c.adapter}) comes in a later Den.`,
        {
          key: "ap.vr.cant.adapter-later",
          vars: { module: c.name, adapter: c.adapter },
        },
      ];
    case "no-health-url":
      return [
        `${c.name} can't run here: no health URL for ${env}.`,
        { key: "ap.vr.cant.no-health-url", vars: { module: c.name, env } },
      ];
  }
}

const SCOPE_LINES: Record<string, string> = {
  changed:
    "Scope: what changed (smoke, plus checks whose files changed since their last result).",
  all: "Scope: everything on this environment.",
  chosen: "Scope: the checks chosen by name.",
};

export function checkVerifyRun(
  d: VerifyServerDeps,
  raw: Record<string, unknown>,
  who: Who = {},
): HeldOpCheck<VerifyRunArgs> {
  const r = verifyPlanOf(d, raw, who);
  if (!r.ok) return r;
  const p = r.plan;
  if (!p.shared)
    return {
      ok: false,
      error:
        "local runs at once, with no Allow: use verify_run on local (POST /api/verify/run)",
    };
  if (p.nothingToRun)
    return {
      ok: false,
      error: `nothing to run on ${p.env}: ${
        p.reason === "unchanged"
          ? "nothing changed since the last results"
          : p.reason === "none-declared"
            ? `project ${p.project} declares no modules`
            : "no module can run here"
      }`,
    };
  const scope = p.chosen ? "chosen" : p.scope;
  const lines: [string, DetailKey][] = [
    [SCOPE_LINES[scope], { key: `ap.vr.scope.${scope}` }],
    ...p.modules.map((m): [string, DetailKey] => [
      `${m.name} (${m.kind}): ${MARK_WORDS[m.mark]}`,
      { key: `ap.vr.mod.${m.mark}`, vars: { module: m.name, kind: m.kind } },
    ]),
    ...p.cantRun.map((c) => cantLine(c, p.env)),
    [
      "This Allow covers this run only. Nothing runs until you Allow it.",
      { key: "ap.vr.once" },
    ],
  ];
  const list = p.modules.map((m) => m.name).join(", ");
  return {
    ok: true,
    personOnly: true,
    summary: `run checks on ${p.env} in project ${p.project}: ${list}`,
    params: { env: p.env, project: p.project, list },
    details: lines.map((l) => l[0]),
    detailKeys: lines.map((l) => l[1]),
    args: {
      project: p.project,
      env: p.env,
      scope: p.scope,
      modules: p.modules.map((m) => m.id),
    },
  };
}

export async function runVerify(
  d: VerifyServerDeps,
  raw: Record<string, unknown>,
  who: Who = {},
  asked?: AskedBy,
): Promise<RunResult | { ok: false; error: string }> {
  const r = verifyPlanOf(d, raw, who);
  if (!r.ok) return r;
  const git = d.git ?? realGit;
  const agent = asked ? asked.agent : who.agent;
  const startedBy: RunActor = agent
    ? { kind: "agent", name: agent }
    : { kind: "person" };
  const allowedBy: RunActor | undefined = asked
    ? asked.decidedBy?.startsWith("auto:")
      ? { kind: "den" }
      : { kind: "person" }
    : undefined;
  return runPlan(r.plan, {
    stateDir: d.stateDir(),
    head: (p) => git.head(p),
    runCmd: d.runCmd ?? spawnCmd,
    probe: d.probe ?? httpProbe,
    by: { startedBy, ...(allowedBy ? { allowedBy } : {}) },
  });
}

const RUN_PATH =
  /^\/api\/verify\/runs\/([A-Za-z0-9][A-Za-z0-9._-]{0,79})(\/report)?$/;

function handleVerifyReads(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: () => VerifyServerDeps,
): boolean {
  const run = RUN_PATH.exec(pathname);
  if (pathname !== "/api/verify/overview" && !run) return false;
  if ((req.method ?? "GET").toUpperCase() !== "GET") {
    sendJson(res, { ok: false, error: "GET only" }, 405);
    return true;
  }
  const q = new URL(req.url ?? "/", "http://den").searchParams;
  const agent = agentPrincipalOf(req);
  const who: Who = agent
    ? { agent: agent.actor.slice("agent:".length), project: agent.workspace }
    : {};
  const deps = d();
  const p = projectOf(deps, q.get("project") ?? undefined, who);
  if (!p.ok) {
    sendJson(res, { ok: false, error: p.error }, 400);
    return true;
  }
  const stateDir = deps.stateDir();
  if (!run) {
    const mods = modulesOf(deps, p.project);
    if (!mods.ok) {
      sendJson(res, { ok: false, error: mods.error }, 400);
      return true;
    }
    const { envs: imported, error: importError } = importedEnvs(deps);
    const org = deps.environments?.() ?? ["local"];
    const envs = [...org, ...imported];
    const { runs } = recentRuns(stateDir, p.project, RECENT_RUNS, imported);
    sendJson(res, {
      ok: true,
      ...(importError ? { importError } : {}),
      ...verifyOverview({
        project: p.project,
        envs,
        imported,
        modules: mods.modules,
        layers: mods.layers,
        latest: readLatest(stateDir, p.project),
        runs,
      }),
    });
    return true;
  }
  const rec = readRunRecord(stateDir, p.project, run[1]);
  if (!rec) {
    sendJson(res, { ok: false, error: `there is no run "${run[1]}"` }, 404);
    return true;
  }
  if (!run[2]) {
    sendJson(res, { ok: true, ...rec });
    return true;
  }
  const name = q.get("module") ?? "";
  const tail = rec.modules.find((m) => m.name === name || m.id === name)?.tail;
  if (!tail?.length) {
    sendJson(
      res,
      { ok: false, error: `run ${rec.runId} kept no output for "${name}"` },
      404,
    );
    return true;
  }
  res.writeHead(200, {
    "Content-Type": "text/plain; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
  });
  res.end(tail.join("\n") + "\n");
  return true;
}

export async function bodyOf(
  req: http.IncomingMessage,
): Promise<Record<string, unknown> | null> {
  try {
    const raw = await readBody(req);
    if (raw.length > 32 * 1024) return null;
    const v: unknown = JSON.parse(raw || "{}");
    return v && typeof v === "object" && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

async function verifyPersonWrite(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: VerifyServerDeps,
): Promise<true> {
  const verb = pathname.endsWith("/import") ? "verify-import" : "verify-remove";
  if ((req.method ?? "GET").toUpperCase() !== "POST") {
    sendJson(res, { ok: false, error: "POST only" }, 405);
    return true;
  }
  const refuse = (
    status: number,
    error: string,
    detail = "",
    code?: string,
  ) => {
    recordAction(
      auditActorOf(req),
      { verb, detail, outcome: "refused", reason: error, code },
      principalOf(req),
    );
    sendJson(res, { ok: false, error, ...(code ? { code } : {}) }, status);
    return true as const;
  };
  if (agentPrincipalOf(req) || auditActorOf(req))
    return refuse(
      403,
      "Only a person can change Verify's results (this is an agent)",
    );
  let settings;
  try {
    settings = readImportSettings(d.verifyConfig?.());
  } catch (e) {
    return refuse(400, (e as Error).message);
  }
  const cap =
    verb === "verify-import" ? settings.maxBytes * 2 + 64 * 1024 : 32 * 1024;
  const raw = await readBodyCapped(req, cap);
  if (raw === null)
    return refuse(
      413,
      `the file is over ${settings.maxBytes} bytes (verify.import.max_bytes)`,
    );
  let body: Record<string, unknown> | null = null;
  try {
    const v: unknown = JSON.parse(raw || "{}");
    if (v && typeof v === "object" && !Array.isArray(v))
      body = v as Record<string, unknown>;
  } catch {
    body = null;
  }
  const str = (k: string) =>
    body && typeof body[k] === "string" ? (body[k] as string) : "";
  const project = str("project");
  if (!body || !project)
    return refuse(
      400,
      verb === "verify-import"
        ? "The body is JSON: { project, env, text }."
        : "The body is JSON: { project, run }.",
    );
  if (!d.projectExists(project))
    return refuse(400, `there is no project "${project}"`);
  const stateDir = d.stateDir();
  let r;
  if (verb === "verify-import") {
    const env = str("env");
    const text = str("text");
    if (!env || !text)
      return refuse(400, "The body is JSON: { project, env, text }.", project);
    r = importVerifyRun({
      stateDir,
      project,
      env,
      text,
      settings,
      orgEnvs: d.environments?.() ?? [],
      cli: product().cli,
    });
  } else {
    const run = str("run");
    if (!run)
      return refuse(400, "The body is JSON: { project, run }.", project);
    r = removeImportedVerifyRun({ stateDir, project, runId: run });
  }
  if (!r.ok) return refuse(400, r.error, project, r.code);
  recordAction(
    auditActorOf(req),
    { verb, detail: `${project}: ${r.summary}`, targetWorkspace: project },
    principalOf(req),
  );
  sendJson(res, { ok: true, summary: r.summary, run_id: r.runId });
  return true;
}

export async function handleVerifyRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  deps: () => VerifyServerDeps,
): Promise<boolean> {
  if (handleVerifyReads(req, res, pathname, deps)) return true;
  if (pathname === "/api/verify/import" || pathname === "/api/verify/remove")
    return verifyPersonWrite(req, res, pathname, deps());
  const plan = pathname === "/api/verify/plan";
  if (!plan && pathname !== "/api/verify/run") return false;
  if ((req.method ?? "GET").toUpperCase() !== "POST") {
    sendJson(res, { ok: false, error: "POST only" }, 405);
    return true;
  }
  const body = await bodyOf(req);
  if (!body) {
    sendJson(
      res,
      {
        ok: false,
        error: "The body is JSON: { project?, env?, scope?, modules? }.",
      },
      400,
    );
    return true;
  }
  const agent = agentPrincipalOf(req);
  const who: Who = agent
    ? { agent: agent.actor.slice("agent:".length), project: agent.workspace }
    : {};
  const d = deps();
  if (plan) {
    const r = verifyPlanOf(d, body, who);
    if (!r.ok) sendJson(res, { ok: false, error: r.error }, 400);
    else sendJson(res, { ok: true, ...r.plan });
    return true;
  }
  const env = body.env === undefined ? "local" : body.env;
  if (env !== "local") {
    sendJson(
      res,
      {
        ok: false,
        code: "needs_allow",
        error: `A run on ${String(env)} waits for a person's Allow: ask with POST /api/approvals { action: "verify_run", args }.`,
      },
      409,
    );
    return true;
  }
  const r = await runVerify(d, body, who);
  recordAction(
    auditActorOf(req),
    r.ok
      ? {
          verb: "verify-run",
          detail: `${r.project} on ${r.env}: ${r.verdict} (exit ${r.exitCode}, run ${r.runId})`,
        }
      : {
          verb: "verify-run",
          detail: "local",
          outcome: "refused",
          reason: r.error,
        },
    principalOf(req),
  );
  if (!r.ok) sendJson(res, r, 400);
  else sendJson(res, r);
  return true;
}
