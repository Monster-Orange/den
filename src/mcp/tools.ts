import { z } from "zod";
import {
  heldWaitText,
  heldWriteWaitMinutes,
  MCP_ACTIONS,
  type ResolvedMcpConfig,
} from "../shared/den-config.js";
import { redactSecrets } from "../secrets/redact.js";
import {
  DenHttpError,
  DenWebDown,
  ForeignWebServer,
  UnidentifiedWebServer,
  type DenApi,
} from "../ui/mcp/api.js";
import { Refusal } from "../ui/mcp/guards.js";
import {
  ScopeRefusal,
  assertGrantExists,
  assertScopeExists,
  crossedWorkspace,
  pinWorkspace,
  type McpScope,
} from "../ui/mcp/scope.js";
import { APPROVAL_TOOLS as HELD_BASE } from "./approval-tools.js";
import { agentRestartTool } from "./agent-restart-tool.js";
import { agentStopTool } from "./agent-stop-tool.js";
import { serviceExecTool } from "./service-exec-tool.js";
import {
  type DenTool,
  HELD_WAIT,
  type ToolContext,
  ROUTE_SINCE,
  versionBefore,
  type Args,
  scopeWorkspacesBody,
  reportCrossWorkspace,
  mySlots,
  lapseNotices,
  ActionFailed,
  ServerRefusal,
} from "./tool-context.js";
import { READ_TOOLS } from "./read-tools.js";
import { readFeatures } from "../shared/read-features.js";
import { HUB_FILE_TOOLS, DIRECT_WRITE_TOOLS } from "./hub-write-tools.js";
import { DEN_ASK_TOOLS } from "./den-ask-tool.js";
export { DEN_ASK_TOOL_NAMES } from "./den-ask-tool.js";
import { ACTION_TOOLS } from "./action-tools.js";
export {
  streamFailed,
  ActionFailed,
  ROUTE_SINCE,
  versionBefore,
} from "./tool-context.js";
export type { ToolContext, DenTool } from "./tool-context.js";
import {
  dbRollbackRehearseTool,
  imageRollbackKeepTool,
} from "./rehearsal-tools.js";
export { READ_TOOL_NAMES } from "./read-tools.js";
export { ACTION_TOOL_NAMES } from "./action-tools.js";
export {
  DIRECT_WRITE_TOOL_NAMES,
  HUB_FILE_TOOL_NAMES,
} from "./hub-write-tools.js";
import { type Feature, type Features } from "../shared/features.js";
const APPROVAL_TOOLS = [
  ...HELD_BASE,
  agentStopTool,
  agentRestartTool,
  dbRollbackRehearseTool,
  imageRollbackKeepTool,
  serviceExecTool,
];
export const APPROVAL_TOOL_NAMES = APPROVAL_TOOLS.map((t) => t.name);

const FEATURE_TOOLS: Record<string, Feature> = {
  verify_run: "verify",
  release_status: "releases",
};

const featureOn = (name: string, features: Features): boolean => {
  const f = FEATURE_TOOLS[name];
  return !f || features[f];
};

export function approvalsState(
  cfg: Pick<ResolvedMcpConfig, "approvals" | "features">,
): string {
  const features = cfg.features ?? readFeatures();
  const names = APPROVAL_TOOL_NAMES.filter((n) => featureOn(n, features));
  return cfg.approvals
    ? `held writes on: ${names.join(", ")} follow the approval policy: one that widens what an agent may do runs only after the person's Allow in the browser; others may run at once (approvals: in user.yml; mcp.approvals: false turns them off)`
    : `held writes off (mcp.approvals: false): ${names.join(", ")} are not registered`;
}

export function toolsFor(cfg: ResolvedMcpConfig, scope?: McpScope): DenTool[] {
  const held = cfg.approvals ? APPROVAL_TOOLS : [];
  const wait = heldWaitText(cfg.heldWaitMinutes ?? heldWriteWaitMinutes());
  const tools = [
    ...READ_TOOLS,
    ...HUB_FILE_TOOLS,
    ...DIRECT_WRITE_TOOLS,
    ...DEN_ASK_TOOLS,
    ...held,
    ...MCP_ACTIONS.filter((a) => cfg.actions.includes(a))
      .map((a) => ACTION_TOOLS[a])
      .filter((t) => !held.some((h) => h.name === t.name)),
  ]
    .filter((t) => featureOn(t.name, cfg.features ?? readFeatures()))
    .map((t) =>
      t.description.includes(HELD_WAIT)
        ? { ...t, description: t.description.split(HELD_WAIT).join(wait) }
        : t,
    );
  return scope ? tools.map((t) => pinnedTool(t, scope)) : tools;
}

const WORKSPACE_TOOLS = new Set([
  "db_rollback_rehearse",
  "image_rollback_keep",
  "status",
  "services",
  "applications",
  "graph",
  "workspaces",
  "logs_search",
  "logs_tail",
  "tests_available",
  "manifest_validate",
  "manifest_draft",
  "service_try",
  "service_exec",
  "stacks",
  "service_up",
  "service_down",
  "service_restart",
  "workspace_sync",
  "run_tests",
  "agent_resume",
  "agent_import",
  "agent_helpers",
]);

export function pinnedTool(t: DenTool, scope: McpScope): DenTool {
  if (!WORKSPACE_TOOLS.has(t.name)) return t;
  const grants = scope.grants ?? [];
  const only =
    ` This project only ("${scope.workspace}"` +
    (grants.length ? `, or a granted one: ${grants.join(", ")}` : "") +
    "); every other project is in org_summary, names and counts only.";
  let shape = t.shape;
  if ("workspace" in t.shape) {
    const rest = { ...t.shape };
    delete rest.workspace;
    shape = grants.length
      ? {
          ...rest,
          workspace: z
            .string()
            .optional()
            .describe(
              `"${scope.workspace}" (the default) or a granted project: ${grants.map((g) => `"${g}"`).join(", ")}; any other is refused`,
            ),
        }
      : rest;
  }
  return { ...t, description: t.description + only, shape };
}

async function readServerInfo(
  api: DenApi,
): Promise<Record<string, unknown> | null> {
  try {
    const info = (await api.get("/api/server-info")) as unknown;
    return info && typeof info === "object"
      ? (info as Record<string, unknown>)
      : null;
  } catch (e) {
    if (e instanceof DenHttpError) return null;
    throw e;
  }
}

async function notFoundMessage(
  e: DenHttpError,
  tool: string,
  ctx: ToolContext,
  info: () => Promise<Record<string, unknown> | null>,
): Promise<string> {
  const plain = `Error: ${tool}: the web server answered 404 for ${e.method} ${e.path}: ${e.body}`;
  const since = ROUTE_SINCE[e.path];
  if (!since) return plain;
  const v = (await info())?.version;
  const version = typeof v === "string" ? v : undefined;
  if (version !== undefined && !versionBefore(version, since)) return plain;
  return (
    `web server is Den ${version ?? `< ${since}`}; ` +
    `${tool} needs >= ${since}: run ${ctx.cli} web restart`
  );
}

async function reportRefusal(
  ctx: ToolContext,
  tool: string,
  args: Args,
  reason: string,
): Promise<void> {
  try {
    await ctx.api.get("/api/activity", {}, "POST", {
      tool,
      ...(typeof args.repo === "string" ? { repo: args.repo } : {}),
      ...(typeof args.service === "string" ? { service: args.service } : {}),
      ...(Array.isArray(args.targets) ? { targets: args.targets } : {}),
      ...(typeof args.path === "string" ? { path: args.path } : {}),
      reason,
    });
  } catch {
    /* empty */
  }
}

function staleEngineMessage(
  tool: string,
  ctx: ToolContext,
  info: Record<string, unknown> | null,
): string | null {
  if (info?.engineStale !== true) return null;
  const ver = (x: unknown) =>
    x &&
    typeof x === "object" &&
    typeof (x as { version?: unknown }).version === "string"
      ? (x as { version: string }).version
      : "unknown";
  return (
    `Error: ${tool}: Den was updated to ${ver(info.onDisk)}, but the web server ` +
    `is still running ${ver(info.loaded)}. Restart it: ${ctx.cli} web restart ` +
    `(or your service restart).`
  );
}

const verifiedScopes = new WeakSet<McpScope>();
async function scopeArgs(
  tool: DenTool,
  args: Args,
  ctx: ToolContext,
  scope: McpScope,
): Promise<Args> {
  if (!verifiedScopes.has(scope)) {
    await assertScopeExists(
      ctx.api,
      scope,
      await scopeWorkspacesBody(ctx.api, scope),
    );
    verifiedScopes.add(scope);
  }
  if (!("workspace" in tool.shape)) return args;
  const pinned = pinWorkspace(tool.name, args, scope);
  const crossed = crossedWorkspace(pinned, scope);
  if (crossed) {
    await assertGrantExists(tool.name, ctx.api, scope, crossed);
    await reportCrossWorkspace(ctx.api, tool.name, crossed);
  }
  return pinned;
}

export async function callTool(
  name: string,
  args: Args,
  ctx: ToolContext,
): Promise<{ text: string; isError: boolean }> {
  const tool = toolsFor(ctx.cfg).find((t) => t.name === name);
  if (!tool)
    return {
      text: `Unknown or disabled tool "${name}". Actions must be named in mcp.actions.`,
      isError: true,
    };
  const said = mySlots.size ? lapseNotices() : [];
  const told = (r: { text: string; isError: boolean }) =>
    said.length ? { ...r, text: [...said, r.text].join("\n\n") } : r;
  return told(await runTool(tool, name, args, ctx));
}

async function runTool(
  tool: DenTool,
  name: string,
  args: Args,
  ctx: ToolContext,
): Promise<{ text: string; isError: boolean }> {
  try {
    const out = await tool.run(
      ctx.scope ? await scopeArgs(tool, args, ctx, ctx.scope) : args,
      ctx,
    );
    const text = typeof out === "string" ? out : JSON.stringify(out, null, 2);
    return { text: redactSecrets(text), isError: false };
  } catch (e) {
    if (e instanceof ActionFailed)
      return {
        text: redactSecrets(JSON.stringify(e.out, null, 2)),
        isError: true,
      };
    let infoRead: Promise<Record<string, unknown> | null> | null = null;
    const info = () => (infoRead ??= readServerInfo(ctx.api).catch(() => null));
    if (e instanceof DenHttpError) {
      const stale = staleEngineMessage(name, ctx, await info());
      if (stale)
        return {
          text: redactSecrets(
            `${stale} (${e.method} ${e.path} answered ${e.status}: ${e.body})`,
          ),
          isError: true,
        };
    }
    if (e instanceof DenHttpError && e.status === 404) {
      const text = await notFoundMessage(e, name, ctx, info).catch(
        (inner: Error) => `Error: ${inner.message}`,
      );
      return { text: redactSecrets(text), isError: true };
    }
    if (
      e instanceof Refusal &&
      !(e instanceof ServerRefusal) &&
      (tool.action || e instanceof ScopeRefusal)
    )
      await reportRefusal(ctx, name, args, e.message);
    const msg =
      e instanceof Refusal
        ? `Refused: ${e.message}`
        : e instanceof DenWebDown ||
            e instanceof ForeignWebServer ||
            e instanceof UnidentifiedWebServer
          ? e.message
          : `Error: ${(e as Error).message}`;
    return { text: redactSecrets(msg), isError: true };
  }
}
