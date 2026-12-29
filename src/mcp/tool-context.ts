import {
  type DenApi,
  type StreamResult,
  DenHttpError,
  type Query,
} from "../ui/mcp/api.js";
import type { ResolvedMcpConfig } from "../shared/den-config.js";
import { type McpScope, ScopeRefusal } from "../ui/mcp/scope.js";
import { GateStore } from "../gate/store.js";
import { z } from "zod";
import type { AgentFact } from "../hub-link/journal-reach.js";
import { Refusal, type ServiceEntryLike } from "../ui/mcp/guards.js";
import { gateView } from "../gate/view.js";
import { gateWorkers } from "../gate/rules.js";
import { scopeBlock, mergeGraphs } from "../ui/mcp/views.js";

export interface ToolContext {
  api: DenApi;
  cfg: ResolvedMcpConfig;
  cli: string;
  scope?: McpScope;
  actor?: string;
  approvalWait?: {
    intervalMs: number;
    waitMs: number;
    sleep?: (ms: number) => Promise<void>;
  };
  env?: Record<string, string | undefined>;
  gates?: GateStore;
  install?: string;
  hubDefault?: () => string;
  agents?: () => Promise<AgentFact[]>;
  ask?: { dir: string; den: string; now?: () => number };
}

export type Args = Record<string, unknown>;

export interface DenTool {
  name: string;
  title: string;
  description: string;
  action: boolean;
  shape: z.ZodRawShape;
  run(args: Args, ctx: ToolContext): Promise<unknown>;
}

const ENVS = [
  "local",
  "dev",
  "sandbox",
  "staging",
  "beta",
  "prod",
  "production",
] as const;
export const PILLARS = [
  "synthetic",
  "integration",
  "performance",
  "smoke",
  "journeys",
  "security",
  "suites",
] as const;

export const envArg = z
  .enum(ENVS)
  .optional()
  .describe("Environment (default local)");

export const noRunArg = z
  .boolean()
  .optional()
  .describe(
    'true: the repo runs nothing (config, docs, rulesets, shared CI): it joins with no services, so nothing starts or is health-checked, and agents work in it. The "it runs nothing" choice, picked',
  );

export const workspaceArg = z
  .string()
  .optional()
  .describe("Den project (default: the focused one)");

export const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.length > 0 ? v : undefined;
export const envOf = (args: Args): string => str(args.env) ?? "local";

export const logsProject = (a: Args, scope?: McpScope): string | undefined =>
  scope ? scope.workspace : str(a.workspace);

export function tail(r: StreamResult, n: number): string[] {
  return r.lines.slice(-n);
}

export class ServerRefusal extends Refusal {}

export function streamFailed(r: StreamResult): boolean {
  if (r.ended === "timeout") return true;
  if (r.exitCode !== undefined && r.exitCode !== 0) return true;
  return r.events.some(
    (e) =>
      e.type === "service-exited" &&
      typeof e.exitCode === "number" &&
      e.exitCode !== 0,
  );
}

export class ActionFailed extends Error {
  constructor(readonly out: Record<string, unknown>) {
    super("action failed");
    this.name = "ActionFailed";
  }
}

function endedLabel(r: StreamResult): string {
  if (r.ended !== "stopped") return r.ended;
  const last = r.events.at(-1)?.type;
  if (last === "ready") return "ready";
  if (last === "service-exited") return "handed-off";
  return r.ended;
}

function streamSummary(r: StreamResult, keep: number) {
  return {
    ended: endedLabel(r),
    ...(r.exitCode !== undefined ? { exitCode: r.exitCode } : {}),
    lines: r.lines.length,
    output: tail(r, keep),
  };
}

export function actionResult(
  r: StreamResult,
  keep: number,
  head: Record<string, unknown> = {},
): Record<string, unknown> {
  const out = { ...head, ...streamSummary(r, keep) };
  if (streamFailed(r)) throw new ActionFailed({ failed: true, ...out });
  return out;
}

export const mySlots = new Map<string, GateStore>();
let defaultGates: GateStore | undefined;
export const gatesOf = (ctx: ToolContext): GateStore =>
  ctx.gates ?? (defaultGates ??= new GateStore());

export function lapseNotices(): string[] {
  const out: string[] = [];
  const live = new Map<GateStore, Set<string>>();
  for (const store of new Set(mySlots.values())) {
    try {
      live.set(store, new Set(store.list().map((e) => e.id)));
    } catch {
      live.set(store, new Set(mySlots.keys()));
    }
  }
  for (const [id, store] of mySlots) {
    if (live.get(store)?.has(id)) continue;
    mySlots.delete(id);
    const last = store
      .events()
      .filter((r) => r.id === id)
      .at(-1);
    if (last?.event === "taken-back-lapsed")
      out.push(
        `Den: Your gate slot ${id} lapsed: it wasn't renewed, and it ran past its estimate, so it went to the next in line. Ask gate_slot_request for a new one before you run heavy tests, and renew it (gate_slot_request with its id) while you work.`,
      );
  }
  return out;
}

const noImpossibleStart = <
  S extends { waitingForPrompt?: true; expectedStart?: string },
>(
  s: S,
): S => {
  if (!s.waitingForPrompt) return s;
  const rest = { ...s };
  delete rest.expectedStart;
  return rest;
};

export function agentSlots<V extends ReturnType<typeof gateView>>(v: V): V {
  return { ...v, slots: v.slots.map(noImpossibleStart) };
}

export function slotView(store: GateStore, id: string) {
  const v = agentSlots(gateView(store));
  const mine = v.slots.find((x) => x.id === id);
  const cpu = mine?.kind === "cpu";
  return {
    ...mine,
    ...(cpu && mine?.granted && !mine.box
      ? { workers: gateWorkers(store.cores(), v.settings.cpuSlots) }
      : {}),
    renewEveryMinutes: v.settings.mcpRenewMinutes,
    heldBy: v.slots
      .filter((x) => x.granted && x.id !== id)
      .map(({ id, kind, who, label, expectedEnd, overrun }) => ({
        id,
        kind,
        who,
        label,
        expectedEnd,
        overrun,
      })),
    queue: v.slots.length,
  };
}

export const read = (
  name: string,
  title: string,
  description: string,
  shape: z.ZodRawShape,
  run: DenTool["run"],
): DenTool => ({ name, title, description, action: false, shape, run });

export async function denUpdateOf(api: DenApi): Promise<unknown> {
  try {
    const body = (await api.get("/api/server-agent/update")) as {
      update?: unknown;
    } | null;
    return body?.update ?? null;
  } catch (e) {
    if (e instanceof DenHttpError && e.status === 404)
      return {
        unknown: `the running Den is older than ${ROUTE_SINCE["/api/server-agent/update"]}: its last update shows after a restart onto a newer one`,
      };
    throw e;
  }
}

export const HELD_WAIT = "[held_writes.wait_minutes]";

export function githubWatchAgent(tool: string, ctx: ToolContext): void {
  if (!(ctx.scope?.actor ?? ctx.actor)?.startsWith("agent:"))
    throw new Refusal(
      `${tool}: a GitHub watch is an agent's (Den tells the agent itself when it finishes); this MCP server isn't an agent's.`,
    );
}

export async function githubWatchCall(
  tool: string,
  call: () => Promise<unknown>,
): Promise<unknown> {
  try {
    return await call();
  } catch (e) {
    if (e instanceof DenHttpError && e.status >= 400 && e.status < 500) {
      let why = e.body;
      try {
        const j = JSON.parse(e.body) as { error?: unknown };
        if (typeof j.error === "string") why = j.error;
      } catch {
        /* empty */
      }
      if (e.status === 403) throw new ScopeRefusal(`${tool}: ${why}`);
      throw new Refusal(`${tool}: ${why}`);
    }
    throw e;
  }
}

export function needPath(tool: string, a: Args): string {
  const p = str(a.path)?.trim();
  if (!p)
    throw new Refusal(`${tool}: give a path (an absolute folder, or ~/…).`);
  return p;
}

export async function refusedOn400(
  tool: string,
  call: () => Promise<unknown>,
): Promise<unknown> {
  try {
    return await call();
  } catch (e) {
    if (e instanceof DenHttpError && e.status === 400)
      throw new Refusal(`${tool}: ${e.body}`);
    throw e;
  }
}

const WORKSPACES_TTL_MS = 5_000;
const workspacesSeen = new WeakMap<McpScope, { at: number; body: unknown }>();
export async function scopeWorkspacesBody(
  api: DenApi,
  scope: McpScope,
): Promise<unknown> {
  const hit = workspacesSeen.get(scope);
  if (hit && Date.now() - hit.at < WORKSPACES_TTL_MS) return hit.body;
  const body = await api.get("/api/workspaces");
  workspacesSeen.set(scope, { at: Date.now(), body });
  return body;
}

export async function withScope(
  api: DenApi,
  scope: McpScope,
  args: Args,
  answer: Record<string, unknown>,
  shows: { count: number; noun: string },
  extraHidden: Record<string, number> = {},
): Promise<Record<string, unknown>> {
  const body = await scopeWorkspacesBody(api, scope);
  return {
    scope: scopeBlock(
      scope,
      body,
      str(args.workspace) ?? scope.workspace,
      shows,
      extraHidden,
    ),
    ...answer,
  };
}

export async function softGet(
  api: DenApi,
  path: string,
  query?: Query,
): Promise<unknown> {
  try {
    return await api.get(path, query);
  } catch (e) {
    if (e instanceof DenHttpError)
      return { error: `${e.status} from ${e.path}` };
    throw e;
  }
}

export async function orgGraph(
  api: DenApi,
  get: (path: string, query?: Query) => Promise<unknown>,
  read?: unknown,
): Promise<unknown> {
  const body = read ?? (await api.get("/api/workspaces"));
  const active =
    body &&
    typeof body === "object" &&
    Array.isArray((body as Record<string, unknown>).active)
      ? ((body as Record<string, unknown>).active as unknown[]).map(String)
      : [];
  if (!active.length) {
    const g = await get("/api/graph");
    return g && typeof g === "object" && !Array.isArray(g)
      ? { map: "org-wide", ...(g as Record<string, unknown>) }
      : g;
  }
  const graphs = await Promise.all(
    active.map(async (workspace) => ({
      workspace,
      graph: await get("/api/graph", { workspace }),
    })),
  );
  return mergeGraphs(graphs);
}

async function findStackService(
  api: DenApi,
  repo: string,
  service: string | undefined,
  workspace: string | undefined,
): Promise<(ServiceEntryLike & { repo: string; service: string }) | null> {
  const { stacks } = (await api.get("/api/stacks", {
    workspace,
    health: "0",
  })) as { stacks?: { name: string; repo: string; services?: string[] }[] };
  if (!Array.isArray(stacks)) return null;
  const lists = (s: (typeof stacks)[number]) =>
    service === undefined ||
    service === s.name ||
    !!s.services?.includes(service);
  const named = stacks.find((s) => s.name === repo);
  const inRepo = stacks.filter((s) => s.repo === repo && lists(s));
  if (service !== undefined && inRepo.length > 1 && !(named && lists(named)))
    throw new Refusal(
      `name the stack: "${service}" is in ${inRepo.map((s) => s.name).join(", ")}.`,
    );
  const found = named && lists(named) ? named : inRepo[0];
  if (!found) return null;
  return {
    repo: found.name,
    service: service ?? found.name,
    commands: ["up", "down", "restart"],
  };
}

export async function findService(
  api: DenApi,
  repo: string,
  service: string | undefined,
  workspace: string | undefined,
): Promise<ServiceEntryLike & { repo: string; service: string }> {
  const list = (await api.get("/api/services", {
    env: "local",
    workspace,
  })) as (ServiceEntryLike & {
    repo: string;
    service: string;
    isEntrypoint?: boolean;
  })[];
  const inRepo = list.filter((s) => s.repo === repo);
  const named = service
    ? inRepo.some((s) => s.service === service)
    : inRepo.length > 0;
  if (!named) {
    const stacked = await findStackService(api, repo, service, workspace);
    if (stacked) return stacked;
  }
  const hit = service
    ? inRepo.find((s) => s.service === service)
    : inRepo.length === 1
      ? inRepo[0]
      : inRepo.find((s) => s.isEntrypoint);
  if (!hit)
    throw new Refusal(
      inRepo.length === 0
        ? `no service in repo "${repo}" in the project.`
        : `name the service: ${repo} has ${inRepo.map((s) => s.service).join(", ")}.`,
    );
  return hit;
}

export const ROUTE_SINCE: Readonly<Record<string, string>> = {
  "/api/approvals": "0.4.15",
  "/api/onboard/status": "0.4.15",
  "/api/onboard/repos": "0.4.15",
  "/api/onboard/manifest": "0.4.15",
  "/api/stacks": "0.2.0",
  "/api/edge": "0.2.0",
  "/api/security/plan": "0.2.0",
  "/api/verify/plan": "0.4.51",
  "/api/verify/run": "0.4.51",
  "/api/server-agent/update": "0.4.64",
  "/api/agents/self/view": "0.4.82",
  "/api/agents/self/issue-write": "0.4.81",
  "/api/agents/self/review-ok": "0.4.119",
  "/api/agents/self/worktree-runs/end": "0.4.133",
};

export function versionBefore(a: string, b: string): boolean {
  const core = (v: string) =>
    v
      .split("-")[0]
      .split(".")
      .map((n) => parseInt(n, 10) || 0);
  const [x, y] = [core(a), core(b)];
  for (let i = 0; i < 3; i++)
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0);
  return false;
}

export async function reportCrossWorkspace(
  api: DenApi,
  tool: string,
  target: string,
): Promise<void> {
  await api.get("/api/activity", {}, "POST", { tool, crossWorkspace: target });
}

export async function crossIfGranted(
  ctx: { api: DenApi; scope: McpScope },
  tool: string,
  ws: string,
): Promise<void> {
  if (ws !== ctx.scope.workspace) await reportCrossWorkspace(ctx.api, tool, ws);
}
