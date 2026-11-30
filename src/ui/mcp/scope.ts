import * as path from "path";
import {
  AGENT_ACTOR_RE,
  WORKSPACE_NAME_RE,
} from "../../sign-in/agent-actor.js";
import type { ResolvedAgentsConfig } from "../../shared/den-config.js";
import type { DenApi } from "./api.js";
import { Refusal } from "./guards.js";
import { scopeReaches } from "../../shared/agents/scope-rule.js";

export interface McpScope {
  workspace: string;
  actor: string;
  grants?: string[];
}

export function scopeWorkspaces(scope: McpScope): string[] {
  return [scope.workspace, ...(scope.grants ?? [])];
}

export class ScopeRefusal extends Refusal {
  constructor(message: string) {
    super(message);
    this.name = "ScopeRefusal";
  }
}

export class ScopeUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScopeUsageError";
  }
}

const FLAGS: Record<string, "workspace" | "actor" | "grant"> = {
  "--workspace": "workspace",
  "-w": "workspace",
  "--actor": "actor",
  "--grant": "grant",
};

export function parseScopeFlags(argv: readonly string[]): {
  scope: McpScope | null;
  rest: string[];
} {
  const got: Partial<Record<"workspace" | "actor", string>> = {};
  const grants: string[] = [];
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const eq = a.indexOf("=");
    const name = a.startsWith("-") && eq !== -1 ? a.slice(0, eq) : a;
    const key = FLAGS[name];
    if (!key) {
      rest.push(a);
      continue;
    }
    let value: string | undefined;
    if (name !== a) value = a.slice(eq + 1);
    else {
      value = argv[i + 1];
      if (value === undefined || value.startsWith("-"))
        throw new ScopeUsageError(`${name} needs a value`);
      i++;
    }
    if (key === "grant") {
      if (!WORKSPACE_NAME_RE.test(value))
        throw new ScopeUsageError(
          `--grant "${printable(value)}" is not a project name`,
        );
      if (!grants.includes(value)) grants.push(value);
      continue;
    }
    if (got[key] !== undefined && got[key] !== value)
      throw new ScopeUsageError(`--${key} given twice`);
    got[key] = value;
  }
  if (got.workspace === undefined && got.actor === undefined) {
    if (grants.length)
      throw new ScopeUsageError(
        "--grant needs --workspace and --actor: a grant widens a scoped server",
      );
    return { scope: null, rest };
  }
  if (got.workspace === undefined)
    throw new ScopeUsageError(
      "--actor needs --workspace: a scoped server serves one project",
    );
  if (got.actor === undefined)
    throw new ScopeUsageError(
      "--workspace needs --actor agent:<id>: a scoped server says who acts",
    );
  if (!WORKSPACE_NAME_RE.test(got.workspace))
    throw new ScopeUsageError(
      `--workspace "${printable(got.workspace)}" is not a project name ` +
        "(letters, digits, dots, dashes, underscores; at most 64)",
    );
  if (!AGENT_ACTOR_RE.test(got.actor))
    throw new ScopeUsageError(
      `--actor "${printable(got.actor)}" is not agent:<id> ` +
        "(the id: letters, digits, dots, dashes, underscores; at most 64)",
    );
  const widened = grants.filter((g) => g !== got.workspace);
  return {
    scope: {
      workspace: got.workspace,
      actor: got.actor,
      ...(widened.length ? { grants: widened } : {}),
    },
    rest,
  };
}

export function checkGrants(
  scope: McpScope,
  agents: Pick<ResolvedAgentsConfig, "agents">,
): string | null {
  const id = scope.actor.slice("agent:".length);
  const allowed = agents.agents[id]?.grants ?? [];
  for (const g of scope.grants ?? [])
    if (!allowed.includes(g))
      return (
        `--grant ${g}: ${scope.actor} has no such grant in agents.${id}.grants ` +
        "of the org config; a grant is config, never a flag alone"
      );
  return null;
}

function printable(v: string): string {
  return v.replace(/[^\x20-\x7e]/g, "?").slice(0, 80);
}

export function printablePath(v: string, max = 160): string {
  const s = v.replace(/[^\x20-\x7e]/g, "?");
  if (s.length <= max) return s;
  const cut = s.lastIndexOf("/");
  const tail = cut >= 0 ? s.slice(cut) : s;
  const room = max - tail.length - 1;
  if (room <= 0) return `…${tail}`;
  const head = s.slice(0, Math.ceil(room / 2));
  const end = s.length - tail.length;
  const more = s.slice(end - (room - head.length), end);
  return `${head}…${more}${tail}`;
}

function grantsNote(scope: McpScope): string {
  return scope.grants?.length
    ? `grants: ${scope.grants.join(", ")}`
    : "no grants";
}

export function grantHint(scope: McpScope, other: string): string {
  const id = scope.actor.slice("agent:".length);
  return (
    `To reach it, a person adds "${printable(other)}" to agents.${id}.grants ` +
    `in the org config and restarts the agent (agents start passes --grant); ` +
    "an agent can't grant itself one. For names and status counts of every " +
    "project, call org_summary."
  );
}

export function otherWorkspace(
  tool: string,
  scope: McpScope,
  other: string,
): ScopeRefusal {
  return new ScopeRefusal(
    `${tool}: this MCP server is scoped to project "${scope.workspace}" ` +
      `(${scope.actor}; ${grantsNote(scope)}); "${printable(other)}" is another project, so nothing was read or run. ` +
      grantHint(scope, other),
  );
}

export function pinWorkspace(
  tool: string,
  args: Record<string, unknown>,
  scope: McpScope,
): Record<string, unknown> {
  const ws = args.workspace;
  if (ws === undefined || ws === null || ws === "")
    return { ...args, workspace: scope.workspace };
  if (!scopeReaches(scope, String(ws)))
    throw otherWorkspace(tool, scope, String(ws));
  return { ...args, workspace: String(ws) };
}

export function crossedWorkspace(
  args: Record<string, unknown>,
  scope: McpScope,
): string | null {
  const ws = args.workspace;
  return typeof ws === "string" && ws && ws !== scope.workspace ? ws : null;
}

interface WorkspacesBody {
  active?: unknown;
  focus?: unknown;
  workspaces?: unknown;
  [k: string]: unknown;
}

const asRecord = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};

export function filterWorkspacesBody(
  body: unknown,
  scope: McpScope,
): Record<string, unknown> {
  const b = asRecord(body) as WorkspacesBody;
  const ws = scope.workspace;
  const served = scopeWorkspaces(scope);
  const only = (v: unknown): Record<string, unknown> => {
    const r = asRecord(v);
    return Object.fromEntries(
      served.filter((n) => n in r).map((n) => [n, r[n]]),
    );
  };
  return {
    active: Array.isArray(b.active)
      ? b.active.filter((n) => served.includes(n as string))
      : [],
    ...(typeof b.focus === "string" && served.includes(b.focus)
      ? { focus: b.focus }
      : {}),
    workspaces: only(b.workspaces),
    ...(b.resolvedDirs !== undefined
      ? { resolvedDirs: only(b.resolvedDirs) }
      : {}),
    ...(b.codeWorkspacePaths !== undefined
      ? { codeWorkspacePaths: only(b.codeWorkspacePaths) }
      : {}),
    scope: {
      workspace: ws,
      actor: scope.actor,
      ...(scope.grants?.length ? { grants: scope.grants } : {}),
    },
  };
}

function focusedOf(body: unknown): string | null {
  const b = asRecord(body) as WorkspacesBody;
  if (typeof b.focus === "string" && b.focus) return b.focus;
  if (Array.isArray(b.active) && typeof b.active[0] === "string")
    return b.active[0];
  return null;
}

export async function assertScopeExists(
  api: DenApi,
  scope: McpScope,
  read?: unknown,
): Promise<unknown> {
  const body = read ?? (await api.get("/api/workspaces"));
  if (!(scope.workspace in asRecord(asRecord(body).workspaces)))
    throw new ScopeRefusal(
      `this MCP server is scoped to project "${scope.workspace}", which does not exist in this distribution.`,
    );
  return body;
}

export async function assertGrantExists(
  tool: string,
  api: DenApi,
  scope: McpScope,
  ws: string,
): Promise<void> {
  const body = await api.get("/api/workspaces");
  if (!(ws in asRecord(asRecord(body).workspaces)))
    throw new ScopeRefusal(
      `${tool}: ${scope.actor} has a grant for project "${printable(ws)}", which does not exist in this distribution; nothing was read or run.`,
    );
}

export async function assertScopeFocused(
  tool: string,
  api: DenApi,
  scope: McpScope,
): Promise<string> {
  const focused = focusedOf(await api.get("/api/workspaces"));
  if (focused && scopeWorkspaces(scope).includes(focused)) return focused;
  throw new ScopeRefusal(
    `${tool}: tests run against the focused project` +
      `${focused ? ` ("${focused}")` : ""}, and this MCP server is scoped to ` +
      `"${scope.workspace}". Focus "${scope.workspace}" first; nothing was read or run.`,
  );
}

interface ScopedEntry {
  repo?: unknown;
  service?: unknown;
  repoPath?: unknown;
}

async function scopedEntries(
  api: DenApi,
  scope: McpScope,
): Promise<ScopedEntry[]> {
  const list = await api.get("/api/services", {
    env: "local",
    workspace: scope.workspace,
  });
  return Array.isArray(list) ? (list as ScopedEntry[]) : [];
}

export async function assertServicesInScope(
  tool: string,
  api: DenApi,
  scope: McpScope,
  targets: readonly { repo: string; service: string }[],
): Promise<void> {
  const entries = await scopedEntries(api, scope);
  const have = new Set(entries.map((e) => `${e.repo}/${e.service}`));
  const outside = targets
    .map((t) => `${t.repo}/${t.service}`)
    .filter((t) => !have.has(t));
  if (outside.length)
    throw new ScopeRefusal(
      `${tool}: ${outside.map(printable).join(", ")} ${outside.length === 1 ? "is" : "are"} not a service ` +
        `of project "${scope.workspace}", the only one this MCP server serves; nothing was read. ` +
        "Logs and service details stay inside each project (logs can hold " +
        "secrets), and a grant does not widen them; org_summary has every " +
        "project's status counts.",
    );
}

export async function assertPathInScope(
  tool: string,
  api: DenApi,
  scope: McpScope,
  p: string,
): Promise<void> {
  if (!path.isAbsolute(p))
    throw new ScopeRefusal(
      `${tool}: a scoped MCP server takes an absolute path inside project "${scope.workspace}"'s repos (or the manifest content).`,
    );
  const target = path.resolve(p);
  const roots = (await scopedEntries(api, scope))
    .map((e) => e.repoPath)
    .filter((r): r is string => typeof r === "string" && r.length > 0)
    .map((r) => path.resolve(r));
  if (!roots.some((r) => target === r || target.startsWith(r + path.sep)))
    throw new ScopeRefusal(
      `${tool}: ${printablePath(p)} is not inside a repo of project "${scope.workspace}", the only one this MCP server serves; nothing was read.`,
    );
}
