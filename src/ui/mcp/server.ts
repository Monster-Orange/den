import { z } from "zod";
import { isServerScope } from "../../shared/agents/server-agent.js";
import { randomUUID } from "crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { agentAuditHeaders } from "../../sign-in/agent-actor.js";
import {
  readAgentsConfig,
  readMcpConfig,
  type ResolvedMcpConfig,
} from "../../shared/den-config.js";
import { readWebPort } from "../../edge/config.js";
import { readFeatures } from "../../shared/read-features.js";
import {
  engineVersion,
  getEngineRoot,
  getStateDir,
} from "../../shared/paths.js";
import {
  engineWatch,
  toolsStaleMessage,
  type EngineCheck,
} from "../../updates/engine-stamp.js";
import {
  ACTOR_TOKEN_FILE_ENV,
  actorTokenOf,
  isAgentTokenEnv,
  lookupActorToken,
} from "../../sign-in/actor-token.js";
import { product } from "../../shared/product.js";
import { DEFAULT_PORT } from "../../shared/constants.js";
import { createDenApi, type DenApi } from "./api.js";
import { ownServer } from "../../edge/server-identity.js";
import {
  approvalsState,
  callTool,
  toolsFor,
  type ToolContext,
} from "../../mcp/tools.js";
import { plural } from "../../shared/plural.js";
import {
  checkGrants,
  parseScopeFlags,
  ScopeUsageError,
  type McpScope,
} from "./scope.js";
import { denWebBase } from "../../edge/web-dial.js";

export interface DenMcpOptions {
  cfg: ResolvedMcpConfig;
  baseUrl: string;
  cli: string;
  session?: string;
  pid?: number;
  api?: DenApi;
  log?: (line: string) => void;
  scope?: McpScope;
  engine?: { check(): EngineCheck };
}

export function mcpInstructions(
  opts: Pick<DenMcpOptions, "cfg" | "cli" | "scope">,
): string {
  const p = product();
  const toolScope = workspaceScope(opts.scope);
  return (
    `${p.title}: local services, projects, logs and tests for this org, ` +
    `through the running ${p.title} web server (\`${opts.cli} web up\`). ` +
    (opts.cfg.actions.length
      ? `Actions enabled: ${opts.cfg.actions.join(", ")}.`
      : "No actions are on (mcp.actions, in config/local/user.yml).") +
    ` The ${approvalsState(opts.cfg)}.` +
    (opts.scope && !toolScope
      ? ` You are this ${p.title}'s own server agent (${opts.scope.actor}): the whole ${p.title}, ` +
        "no project. Each write is held until the person allows it in the browser. " +
        "den_restart_server restarts this Den; den_update updates it from npm and rolls back by itself if the new version doesn't come up. Den tells you when it is back. " +
        `${(opts.cfg.features ?? readFeatures()).releases ? "release_status" : "status"} shows Den's last update of itself, with the new Den's doctor results. ` +
        "onboard_status says what is set up: start there."
      : opts.scope
        ? ` Scoped to project "${opts.scope.workspace}" as ${opts.scope.actor}: ` +
          "a call naming another project is refused, and lists show this one only, " +
          "each with a `scope` block saying how much is hidden. org_summary has " +
          "every project and repo (names and status counts), the graph, the " +
          "edge and the environments: start there for the whole picture. " +
          "whoami says whether Hub's tools are yours: if Hub is connected but " +
          "they are missing, ask the person to restart you from Den (it keeps " +
          "this conversation); never ask them to make a token."
        : ` org_summary has the whole ${p.title} at a glance: start there.`)
  );
}

export function createDenMcpServer(opts: DenMcpOptions): McpServer {
  const p = product();
  const session = opts.session ?? randomUUID();
  const log = opts.log ?? ((l: string) => process.stderr.write(`${l}\n`));
  const toolScope = workspaceScope(opts.scope);
  const tools = toolsFor(opts.cfg, toolScope);
  const engine = opts.engine ?? engineWatch(getEngineRoot);
  const isAgent = opts.scope?.actor.startsWith("agent:") === true;
  const server = new McpServer(
    { name: p.name, version: engineVersion() ?? "0.0.0" },
    {
      instructions: mcpInstructions(opts),
    },
  );

  const client = () => server.server.getClientVersion();
  const api =
    opts.api ??
    createDenApi({
      baseUrl: opts.baseUrl,
      cli: opts.cli,
      identity: { own: ownServer() },
      headers: () =>
        agentAuditHeaders({
          client: client()?.name ?? "unknown",
          clientVersion: client()?.version ?? "unknown",
          mcpPid: opts.pid ?? process.pid,
          session,
          ...scopeInfo(opts.scope),
        }),
    });
  const ctx: ToolContext = {
    api,
    cfg: opts.cfg,
    cli: opts.cli,
    ...(toolScope ? { scope: toolScope } : {}),
    ...(opts.scope ? { actor: opts.scope.actor } : {}),
  };

  const unpinned = new Map(toolsFor(opts.cfg).map((t) => [t.name, t]));
  const schemaOf = (t: (typeof tools)[number]) =>
    toolScope &&
    !("workspace" in t.shape) &&
    "workspace" in (unpinned.get(t.name)?.shape ?? {})
      ? z.object(t.shape).passthrough()
      : t.shape;
  for (const t of tools) {
    server.registerTool(
      t.name,
      {
        title: t.title,
        description: t.description,
        inputSchema: schemaOf(t),
        annotations: {
          readOnlyHint: !t.action,
          destructiveHint: t.action,
          openWorldHint: false,
        },
      },
      async (args: Record<string, unknown>) => {
        const r = await callTool(t.name, args ?? {}, ctx);
        if (t.action || r.isError) {
          const who = client();
          log(
            `[mcp] ${t.name} ${r.isError ? "refused/failed" : "ok"} · ` +
              (opts.scope
                ? `${opts.scope.actor} in ${opts.scope.workspace} · `
                : "") +
              `${who?.name ?? "unknown"} ${who?.version ?? ""} · session ${session}` +
              (r.isError ? ` · ${r.text.split("\n")[0]}` : ""),
          );
        }
        const e = engine.check();
        return {
          content: [
            { type: "text" as const, text: r.text },
            ...(e.stale
              ? [
                  {
                    type: "text" as const,
                    text: toolsStaleMessage(e, isAgent),
                  },
                ]
              : []),
          ],
          isError: r.isError,
        };
      },
    );
  }
  return server;
}

function workspaceScope(scope: McpScope | undefined): McpScope | undefined {
  return scope && !isServerScope(scope.workspace) ? scope : undefined;
}

function scopeInfo(scope: McpScope | undefined): {
  agent?: string;
  workspace?: string;
} {
  return scope ? { agent: scope.actor, workspace: scope.workspace } : {};
}

function parsePort(argv: string[]): number | undefined {
  const i = argv.indexOf("--port");
  const raw =
    i !== -1
      ? argv[i + 1]
      : argv.find((a) => a.startsWith("--port="))?.slice(7);
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 65535)
    throw new Error(`--port must be a port number, got "${raw}"`);
  return n;
}

export const MCP_USAGE = (cli: string): string =>
  [
    `Usage: ${cli} mcp [--port <web port>]`,
    `       ${cli} mcp --list`,
    `       ${cli} mcp --call <tool> ['<json args>']`,
    `       ${cli} mcp --workspace <ws> --actor agent:<id> [--grant <ws>…] [...]`,
    "",
    `An MCP server over stdio for agents, a client of the running web server`,
    `(\`${cli} web up\`; default port: config web.port). Read tools always;`,
    "actions only as named in the org config's mcp.actions. See docs/distributions.md.",
    "",
    "--list prints the tool names; --call runs one tool through the same guards,",
    "prints its text result and exits 1 if the tool reports an error.",
    "",
    "--workspace + --actor (both, or neither) scope the server to one project:",
    "a call naming another is refused, lists show that one only, and every call",
    "is recorded as agent:<id>. It binds cooperating agents only: the web",
    "server's HTTP API does not check the scope yet.",
    "",
    "--grant <ws> (repeatable) also serves another project, only when the org",
    "config's agents.<id>.grants lists it; each such call is recorded with both",
    "projects. `agents start` passes an agent's grants for you.",
    "",
    `Register it with your agents: ${cli} mcp clients, then ${cli} mcp connect <client> (or --all).`,
  ].join("\n");

export function unknownMcpArg(argv: readonly string[]): string | null {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--list") continue;
    if (a === "--port") {
      i++;
      continue;
    }
    if (a.startsWith("--port=")) continue;
    if (a === "--call") {
      i++;
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) i++;
      continue;
    }
    return a;
  }
  return null;
}

export type OneShot =
  | { kind: "list" }
  | { kind: "call"; tool: string; args: Record<string, unknown> };

export function parseOneShot(argv: string[]): OneShot | null {
  const i = argv.indexOf("--call");
  if (i !== -1) {
    const tool = argv[i + 1];
    if (!tool || tool.startsWith("-"))
      throw new Error("--call needs a tool name: --call <tool> ['<json>']");
    const raw = argv[i + 2];
    if (raw === undefined || raw.startsWith("--"))
      return { kind: "call", tool, args: {} };
    let args: unknown;
    try {
      args = JSON.parse(raw);
    } catch (e) {
      throw new Error(
        `--call ${tool}: arguments are not JSON (${(e as Error).message})`,
      );
    }
    if (args === null || typeof args !== "object" || Array.isArray(args))
      throw new Error(`--call ${tool}: arguments must be a JSON object`);
    return { kind: "call", tool, args: args as Record<string, unknown> };
  }
  return argv.includes("--list") ? { kind: "list" } : null;
}

export interface OneShotOptions {
  cfg: ResolvedMcpConfig;
  cli: string;
  api: DenApi;
  scope?: McpScope;
  out?: (text: string) => void;
  err?: (text: string) => void;
}

export async function runOneShot(
  shot: OneShot,
  opts: OneShotOptions,
): Promise<number> {
  const out = opts.out ?? ((t: string) => process.stdout.write(t));
  const toolScope = workspaceScope(opts.scope);
  const tools = toolsFor(opts.cfg, toolScope);
  if (shot.kind === "list") {
    const names = tools.map((t) => t.name);
    out(names.length ? `${names.join("\n")}\n` : "");
    (opts.err ?? ((t: string) => process.stderr.write(t)))(
      `${approvalsState(opts.cfg)}\n`,
    );
    return 0;
  }
  const ctx: ToolContext = {
    api: opts.api,
    cfg: opts.cfg,
    cli: opts.cli,
    ...(toolScope ? { scope: toolScope } : {}),
    ...(opts.scope ? { actor: opts.scope.actor } : {}),
  };
  let args = shot.args;
  const tool = tools.find((t) => t.name === shot.tool);
  if (tool) {
    const shape =
      toolScope && !("workspace" in tool.shape) && "workspace" in args
        ? { ...tool.shape, workspace: z.string().optional() }
        : tool.shape;
    const parsed = z.object(shape).strict().safeParse(args);
    if (!parsed.success) {
      const err = opts.err ?? ((t: string) => process.stderr.write(t));
      const lines = parsed.error.issues.map((i) => {
        const at = i.path.length ? i.path.join(".") : "(arguments)";
        return `  ${at}: ${i.message}`;
      });
      const keys = Object.keys(tool.shape);
      err(
        `--call ${shot.tool}: invalid arguments\n${lines.join("\n")}\n` +
          `  takes: ${keys.length ? keys.join(", ") : "no arguments"}\n`,
      );
      return 2;
    }
    args = parsed.data as Record<string, unknown>;
  }
  const r = await callTool(shot.tool, args, ctx);
  out(r.text.endsWith("\n") ? r.text : `${r.text}\n`);
  return r.isError ? 1 : 0;
}

export function actorTokenRefusal(
  scope: McpScope | null,
  env: NodeJS.ProcessEnv,
  stateDir: string,
): string | null {
  if (!isAgentTokenEnv(env)) return null;
  const token = actorTokenOf(env);
  if (token === undefined)
    return `the agent's token can't be read (${ACTOR_TOKEN_FILE_ENV}): restart or resume the agent`;
  const rec = lookupActorToken(stateDir, token);
  if (!rec)
    return "the agent's token is not a live actor token of this distribution (stopped, resumed, or never minted here)";
  if (rec.revokedAt)
    return "the agent's token was revoked (`web logout --all`): restart or resume the agent to get a new one";
  if (scope && scope.actor !== rec.actor)
    return `--actor ${scope.actor} does not match the agent's token, which is ${rec.actor}'s`;
  if (scope && scope.workspace !== rec.workspace)
    return `--workspace ${scope.workspace} does not match the agent's token, which is project ${rec.workspace}'s`;
  return null;
}

export function mcpStartupLine(o: {
  cli: string;
  tools: number;
  actions: readonly string[];
  baseUrl: string;
  scope: McpScope | null;
  verified: boolean;
}): string {
  const { scope } = o;
  const actor = scope
    ? o.verified
      ? scope.actor
      : `${scope.actor} (unverified: no agent token)`
    : "";
  return (
    `${o.cli} mcp: ${plural(o.tools, "tool")} ` +
    `(${o.actions.length ? `actions: ${o.actions.join(", ")}` : "read only"}) → ${o.baseUrl}` +
    (scope ? ` · scoped to ${scope.workspace} as ${actor}` : "") +
    (scope?.grants?.length ? ` · grants: ${scope.grants.join(", ")}` : "") +
    "\n"
  );
}

export async function runMcp(rawArgv: string[]): Promise<void> {
  const cli = product().cli;
  if (rawArgv[0] === "headers") {
    process.exitCode = await runMcpHeaders(rawArgv.slice(1));
    return;
  }
  if (rawArgv.includes("-h") || rawArgv.includes("--help")) {
    process.stderr.write(`${MCP_USAGE(cli)}\n`);
    return;
  }
  let scope: McpScope | null;
  let argv: string[];
  try {
    ({ scope, rest: argv } = parseScopeFlags(rawArgv));
  } catch (e) {
    if (!(e instanceof ScopeUsageError)) throw e;
    process.stderr.write(
      `${cli} mcp: ${e.message}\n` +
        `Usage: ${cli} mcp --workspace <ws> --actor agent:<id> [--port <n>] [--list | --call <tool> ['<json>']]\n`,
    );
    process.exitCode = 2;
    return;
  }
  const unknown = unknownMcpArg(argv);
  if (unknown !== null) {
    process.stderr.write(
      `${cli} mcp: unknown argument "${unknown.replace(/[^\x20-\x7e]/g, "?").slice(0, 80)}"\n${MCP_USAGE(cli)}\n`,
    );
    process.exitCode = 2;
    return;
  }
  const refusedToken = actorTokenRefusal(scope, process.env, getStateDir());
  if (refusedToken) {
    process.stderr.write(`${cli} mcp: ${refusedToken}\n`);
    process.exitCode = 2;
    return;
  }
  if (scope?.grants?.length) {
    let refused: string | null;
    try {
      refused = checkGrants(scope, readAgentsConfig());
    } catch (e) {
      refused = (e as Error).message;
    }
    if (refused) {
      process.stderr.write(`${cli} mcp: ${refused}\n`);
      process.exitCode = 2;
      return;
    }
  }
  let port = parsePort(argv);
  if (port === undefined) {
    try {
      port = readWebPort();
    } catch {
      port = DEFAULT_PORT;
    }
  }
  const cfg = readMcpConfig();
  const baseUrl = denWebBase(port);
  const shot = parseOneShot(argv);
  if (shot) {
    const session = randomUUID();
    const api = createDenApi({
      baseUrl,
      cli,
      identity: { own: ownServer() },
      headers: () =>
        agentAuditHeaders({
          client: `${cli} mcp --call`,
          clientVersion: engineVersion() ?? "unknown",
          mcpPid: process.pid,
          session,
          ...scopeInfo(scope ?? undefined),
        }),
    });
    if (scope)
      process.stderr.write(
        `${cli} mcp --call: scoped to ${scope.workspace} as ${scope.actor}` +
          (scope.grants?.length
            ? ` · grants: ${scope.grants.join(", ")}`
            : "") +
          "\n",
      );
    process.exitCode = await runOneShot(shot, {
      cfg,
      cli,
      api,
      ...(scope ? { scope } : {}),
    });
    return;
  }
  const server = createDenMcpServer({
    cfg,
    baseUrl,
    cli,
    ...(scope ? { scope } : {}),
  });
  await server.connect(new StdioServerTransport());
  process.stderr.write(
    mcpStartupLine({
      cli,
      tools: toolsFor(cfg).length,
      actions: cfg.actions,
      baseUrl,
      scope,
      verified: isAgentTokenEnv(process.env),
    }),
  );
}

export async function runMcpHeaders(argv: string[]): Promise<number> {
  const cli = product().cli;
  const name = argv[0];
  if (!name || argv.length !== 1) {
    process.stderr.write(`Usage: ${cli} mcp headers <server name>\n`);
    return 2;
  }
  const { projectMcpHeaders, parseProjectMcpServers } =
    await import("../../shared/agents/project-mcp.js");
  const { workspaceMcpServersRaw } =
    await import("../../projects/environment-manager/workspaces.js");
  const { getSecretsProvider, namedSecretRef } =
    await import("../../secrets/stores/index.js");
  const r = await projectMcpHeaders(name, {
    env: process.env,
    stateDir: getStateDir(),
    servers: (ws) => parseProjectMcpServers(workspaceMcpServersRaw(ws)).servers,
    secret: async (ref) => {
      const sref = namedSecretRef(ref);
      if (!sref) throw new Error(`secrets.refs.${ref} is not set`);
      return getSecretsProvider().get(sref);
    },
  });
  if (!r.ok) {
    process.stderr.write(`${cli} mcp headers: ${r.error}\n`);
    return 1;
  }
  process.stdout.write(`${r.json}\n`);
  return 0;
}
