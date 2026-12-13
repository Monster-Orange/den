import {
  type DetailKey,
  reviewLines as review,
  line as rl,
} from "../approvals/review-lines.js";
import {
  type PermissionIntent,
  checkIntent,
  DEFAULT_INTENT,
} from "../shared/agents/permissions.js";
import {
  type AgentsResolved,
  projectMcpServers,
  strictLocked,
  usage,
} from "./deps-cli.js";
import { personaFor } from "./persona-pin.js";
import {
  listRecords,
  type AgentRecord,
  writeRecord,
  readRecord,
} from "../shared/agents/records.js";
import { getRuntime } from "../shared/agents/runtimes.js";
import { ownModeOf, modeResolver, effectiveMode } from "./relaunch-cli.js";
import type { ModeSource } from "../shared/agents/effective-mode.js";
import {
  type CommandLineOf,
  psCommandLine,
} from "../shared/agents/running-mode.js";
import {
  workspacePermissionOf,
  installPermissionOf,
  runtimeFor,
} from "./start-cli.js";
import {
  isServerScope,
  SERVER_AGENT_ID,
} from "../shared/agents/server-agent.js";
import { agentsConfig, checkWorkspaceName, personaLookup } from "./rows-cli.js";
import { personas } from "./personas-cli.js";
import {
  INTENT_RANK,
  agentRecord,
  folderTarget,
  checkRepoName,
  agentLine,
  setAgentFolder,
  workspaceRepoFolders,
  proposeRepo,
} from "./import-create-cli.js";
import {
  type ProjectMcpServer,
  checkProjectMcpServer,
} from "../shared/agents/project-mcp.js";
import { HUB_SERVER } from "../hub-link/hub.js";
import { type AppFeedConfig, checkAppFeed } from "../apps/app-feeds.js";
import {
  type FeedOwnAddresses,
  feedSelfProblem,
  feedAddressLocal,
} from "../apps/feed-address.js";
import { edgeDomains } from "../edge/render.js";
import { readEdgeConfig } from "../edge/config.js";
import * as path from "path";
import { stopAgent, startFresh } from "./lifecycle-cli.js";

export type HeldOpCheck<A> =
  | {
      ok: true;
      personOnly?: boolean;
      summary: string;
      params: Record<string, string>;
      details: string[];
      detailKeys?: (DetailKey | null)[];
      args: A;
      ownMode?: OwnModeAgent[];
      choices?: string[];
    }
  | { ok: false; error: string };

export interface ProjectModeArgs {
  project: string;
  mode: PermissionIntent | null;
  follow?: true;
}

export interface OwnModeAgent {
  agent: string;
  mode: PermissionIntent;
}

export function projectAgentModes(
  d: AgentsResolved,
  ws: string,
): { following: string[]; ownMode: OwnModeAgent[] } {
  const following: string[] = [];
  const ownMode: OwnModeAgent[] = [];
  for (const rec of listRecords(d.stateDir())) {
    if (rec.workspace !== ws || !getRuntime(rec.runtime)?.permissions) continue;
    const own = ownModeOf(rec);
    if (own) ownMode.push({ agent: rec.id, mode: own });
    else following.push(rec.id);
  }
  following.sort();
  ownMode.sort((a, b) => a.agent.localeCompare(b.agent));
  return { following, ownMode };
}

export function followProjectMode(
  d: AgentsResolved,
  ws: string,
): OwnModeAgent[] {
  const { ownMode } = projectAgentModes(d, ws);
  for (const o of ownMode) setAgentPermission(d, o.agent, ws, null);
  return ownMode;
}

export interface ProjectAgentMode {
  agent: string;
  name?: string;
  mode: PermissionIntent;
  source: ModeSource;
  running?: PermissionIntent;
  stopped?: true;
}

export async function projectModeView(
  d: AgentsResolved,
  ws: string,
  commandLineOf: CommandLineOf = psCommandLine,
): Promise<{
  project: string;
  mode: PermissionIntent | null;
  install: PermissionIntent | null;
  agents: ProjectAgentMode[];
  own: number;
}> {
  const mode = workspacePermissionOf(d, ws) ?? null;
  const install = installPermissionOf(d) ?? null;
  const c = await d.connectExisting();
  let live: { ref: { id: string }; pid?: number; exited?: unknown }[] = [];
  try {
    live = c ? (await c.list()).filter((x) => !x.exited) : [];
  } finally {
    c?.close();
  }
  const resolve = modeResolver(d, commandLineOf);
  const agents: ProjectAgentMode[] = [];
  for (const rec of listRecords(d.stateDir())) {
    if (rec.workspace !== ws) continue;
    const session = live.find((x) => x.ref.id === rec.session.id);
    const m = resolve(rec, session?.pid);
    if (!m) continue;
    agents.push({
      agent: rec.id,
      ...(rec.displayName ? { name: rec.displayName } : {}),
      mode: m.want,
      source: m.source,
      ...(session && m.running && m.running !== m.want
        ? { running: m.running }
        : {}),
      ...(session ? {} : { stopped: true as const }),
    });
  }
  agents.sort((a, b) => a.agent.localeCompare(b.agent));
  return {
    project: ws,
    mode,
    install,
    agents,
    own: agents.filter((a) => a.source === "own").length,
  };
}

export function checkProjectMode(
  d: AgentsResolved,
  raw: Record<string, unknown>,
  who: { agent?: string; project?: string } = {},
): HeldOpCheck<ProjectModeArgs> {
  const no = (error: string): HeldOpCheck<ProjectModeArgs> => ({
    ok: false,
    error,
  });
  try {
    const p = raw.project;
    if (p !== undefined && p !== null && typeof p !== "string")
      return no("project must be text");
    const ws = typeof p === "string" ? p.trim() : "";
    if (isServerScope(ws))
      return no(
        `${ws} is Den's own agent's place, not a project: a person sets its mode in Settings`,
      );
    checkWorkspaceName("project_mode", ws);
    if (!d.workspaceExists(ws)) return no(`no project "${ws}"`);
    if (who.project && !isServerScope(who.project) && who.project !== ws)
      return no(
        `${who.agent ?? "this agent"} works in project ${who.project}: it can set that project's mode only, not project ${ws}'s`,
      );
    const m = raw.mode;
    if (m !== null && typeof m !== "string")
      return no("mode is ask, edits, auto or all, or null for none");
    const mode = m === null ? null : checkIntent(m.trim(), "mode");
    const now = workspacePermissionOf(d, ws) ?? null;
    if (now === mode)
      return no(`project ${ws}'s mode is already ${mode ?? "none"}`);
    const from = now ?? "none";
    const to = mode ?? "none";
    const install = installPermissionOf(d);
    const before = INTENT_RANK[now ?? install ?? DEFAULT_INTENT];
    const after = mode ?? install;
    const loosens =
      (after === undefined ? INTENT_RANK.all + 1 : INTENT_RANK[after]) > before;
    const warn = `This lets agents in ${ws} act without asking you.`;
    const line = `set project ${ws}'s mode: ${from} → ${to}`;
    const { ownMode } = projectAgentModes(d, ws);
    const follow = ownMode.length > 0 && raw.follow === true;
    const rankAfter =
      after === undefined ? INTENT_RANK.all + 1 : INTENT_RANK[after];
    const widensOwn = ownMode.some((o) => rankAfter > INTENT_RANK[o.mode]);
    const ownList = ownMode.map((o) => `${o.agent} (${o.mode})`).join(", ");
    const lines: [string, DetailKey][] = [
      ...(loosens
        ? [
            [warn, { key: "ap.pm.warn", vars: { project: ws } }] as [
              string,
              DetailKey,
            ],
          ]
        : []),
      [`Project: ${ws}`, { key: "ap.pm.project", vars: { project: ws } }],
      [`Now: ${from}`, { key: "ap.pm.now", vars: { mode: from } }],
      mode === null
        ? [
            "Then: none (agents start in the install's mode, else their persona's)",
            { key: "ap.pm.thenNone" },
          ]
        : [`Then: ${to}`, { key: "ap.pm.then", vars: { mode: to } }],
      [
        "New agents start in it; running agents switch after their current turn, in the same conversation.",
        { key: "ap.pm.switch" },
      ],
      ...(ownMode.length
        ? [
            [
              `These keep their own mode and won't follow the project: ${ownList}`,
              {
                key: "ap.pm.own",
                vars: { list: ownList },
              },
            ] as [string, DetailKey],
          ]
        : []),
      ...(follow
        ? [
            [
              "And makes them follow the project: their own mode is cleared.",
              { key: "ap.pm.follow" },
            ] as [string, DetailKey],
          ]
        : []),
    ];
    return {
      ok: true,
      ...(loosens || widensOwn ? { personOnly: true } : {}),
      ...(ownMode.length ? { ownMode, choices: ["follow"] } : {}),
      summary: loosens
        ? `${warn} ${line.charAt(0).toUpperCase()}${line.slice(1)}`
        : line,
      params: { project: ws, from, to, ...(loosens ? { loosens: "1" } : {}) },
      details: lines.map((l) => l[0]),
      detailKeys: lines.map((l) => l[1]),
      args: { project: ws, mode, ...(follow ? { follow: true as const } : {}) },
    };
  } catch (e) {
    return no((e as Error).message);
  }
}

export async function runProjectMode(
  d: AgentsResolved,
  raw: Record<string, unknown>,
): Promise<
  | {
      ok: true;
      project: string;
      mode: PermissionIntent | null;
      following?: string[];
      ownMode?: OwnModeAgent[];
    }
  | { ok: false; error: string }
> {
  const c = checkProjectMode(d, raw);
  if (!c.ok) return c;
  const ws = c.args.project;
  d.saveWorkspacePermission(ws, c.args.mode);
  if (c.args.follow) followProjectMode(d, ws);
  const now = projectAgentModes(d, ws);
  return {
    ok: true,
    project: ws,
    mode: c.args.mode,
    ...(now.following.length || now.ownMode.length ? now : {}),
  };
}

export function projectMcpView(
  d: AgentsResolved,
  ws: string,
): { project: string; servers: { name: string; url: string }[] } {
  return {
    project: ws,
    servers: projectMcpServers(d, ws).map((s) => ({
      name: s.name,
      url: s.url,
    })),
  };
}

function projectMcpTarget(
  d: AgentsResolved,
  raw: Record<string, unknown>,
  who: { agent?: string; project?: string },
  action: string,
  verb: string,
): { ok: true; ws: string } | { ok: false; error: string } {
  const p = raw.project;
  if (p !== undefined && p !== null && typeof p !== "string")
    return { ok: false, error: "project must be text" };
  const ws = typeof p === "string" ? p.trim() : "";
  if (isServerScope(ws))
    return {
      ok: false,
      error: `${ws} is Den's own agent's place, not a project`,
    };
  checkWorkspaceName(action, ws);
  if (!d.workspaceExists(ws)) return { ok: false, error: `no project "${ws}"` };
  if (who.project && !isServerScope(who.project) && who.project !== ws)
    return {
      ok: false,
      error: `${who.agent ?? "this agent"} works in project ${who.project}: it can ${verb} that project only, not project ${ws}`,
    };
  return { ok: true, ws };
}

function flatMcpArgs(raw: Record<string, unknown>): Record<string, unknown> {
  const sv = raw.server;
  if (!sv || typeof sv !== "object" || Array.isArray(sv)) return raw;
  const s = sv as Record<string, unknown>;
  return {
    project: raw.project,
    name: s.name,
    url: s.url,
    bearer: s.bearer ? s.bearer : null,
  };
}

function projectMcpServerOf(
  d: AgentsResolved,
  ws: string,
  rawName: unknown,
): { ok: true; server: ProjectMcpServer } | { ok: false; error: string } {
  const name = typeof rawName === "string" ? rawName.trim() : "";
  if (!name) return { ok: false, error: "name: give the MCP's name" };
  const server = projectMcpServers(d, ws).find((s) => s.name === name);
  return server
    ? { ok: true, server }
    : { ok: false, error: `project ${ws} has no MCP server "${name}"` };
}

export interface ProjectMcpAddArgs {
  project: string;
  server: ProjectMcpServer;
}

export function checkProjectMcpAdd(
  d: AgentsResolved,
  raw: Record<string, unknown>,
  who: { agent?: string; project?: string } = {},
): HeldOpCheck<ProjectMcpAddArgs> {
  const no = (error: string): HeldOpCheck<ProjectMcpAddArgs> => ({
    ok: false,
    error,
  });
  try {
    const a = flatMcpArgs(raw);
    const t = projectMcpTarget(d, a, who, "project_mcp_add", "add to");
    if (!t.ok) return t;
    const ws = t.ws;
    const c = checkProjectMcpServer(
      { name: a.name, url: a.url, bearer: a.bearer },
      [d.cli, HUB_SERVER],
    );
    if (!c.ok) return no(c.error);
    const server = c.server;
    if (projectMcpServers(d, ws).some((s) => s.name === server.name))
      return no(`project ${ws} already has an MCP server "${server.name}"`);
    if (server.bearer && !d.secretRefSet(server.bearer))
      return no(
        `secrets.refs.${server.bearer} is not set: a person adds it to the install's config first`,
      );
    const lines: [string, DetailKey][] = [
      [
        `This gives agents in ${ws} new tools, and sends their calls to ${server.url}.`,
        { key: "ap.mcp.warn", vars: { project: ws, url: server.url } },
      ],
      [`Project: ${ws}`, { key: "ap.pm.project", vars: { project: ws } }],
      [
        `MCP: ${server.name} at ${server.url}`,
        { key: "ap.mcp.server", vars: { name: server.name, url: server.url } },
      ],
      server.bearer
        ? [
            `Bearer: read from secrets.refs.${server.bearer} at each call; never written to the agent's files or env.`,
            { key: "ap.mcp.bearer", vars: { ref: server.bearer } },
          ]
        : [
            "No bearer: its calls carry no Authorization header.",
            { key: "ap.mcp.noBearer" },
          ],
      [
        `Agents in ${ws} get it at their next start or resume.`,
        { key: "ap.mcp.next", vars: { project: ws } },
      ],
    ];
    return {
      ok: true,
      personOnly: true,
      summary: `add MCP ${server.name} (${server.url}) to project ${ws}'s agents`,
      params: { project: ws, name: server.name, url: server.url },
      details: lines.map((l) => l[0]),
      detailKeys: lines.map((l) => l[1]),
      args: { project: ws, server },
    };
  } catch (e) {
    return no((e as Error).message);
  }
}

export async function runProjectMcpAdd(
  d: AgentsResolved,
  raw: Record<string, unknown>,
): Promise<
  | { ok: true; project: string; servers: { name: string; url: string }[] }
  | { ok: false; error: string }
> {
  const c = checkProjectMcpAdd(d, raw);
  if (!c.ok) return c;
  const ws = c.args.project;
  d.saveWorkspaceMcpServers(ws, [...projectMcpServers(d, ws), c.args.server]);
  return { ok: true, ...projectMcpView(d, ws) };
}

function feedEntries(d: AgentsResolved, ws: string): Record<string, unknown>[] {
  const raw = d.workspaceEventFeeds(ws);
  return Array.isArray(raw)
    ? raw.filter(
        (e): e is Record<string, unknown> =>
          !!e && typeof e === "object" && !Array.isArray(e),
      )
    : [];
}

const feedNameOf = (e: Record<string, unknown>) =>
  typeof e.name === "string" ? e.name.trim() : "";

function feedEntry(f: AppFeedConfig): Record<string, unknown> {
  return {
    name: f.name,
    agent: f.agent,
    url: f.url,
    ...(f.listUrl ? { list_url: f.listUrl } : {}),
    ...(f.bearer ? { bearer: f.bearer } : {}),
    ...(f.publicOnly ? { public_only: true } : {}),
  };
}

export function projectAgentIds(d: AgentsResolved, ws: string): string[] {
  return listRecords(d.stateDir())
    .filter((r) => r.workspace === ws)
    .map((r) => r.id)
    .sort();
}

async function ownFeedAddresses(d: AgentsResolved): Promise<FeedOwnAddresses> {
  const hosts: string[] = [];
  const ports: number[] = [];
  const add = (u: string | null | undefined, port = false) => {
    if (!u) return;
    try {
      const x = new URL(u);
      hosts.push(x.hostname.replace(/^\[|\]$/g, ""));
      if (port)
        ports.push(Number(x.port || (x.protocol === "https:" ? 443 : 80)));
    } catch {
      /* empty */
    }
  };
  try {
    add(d.webUrl());
  } catch {
    /* empty */
  }
  try {
    const base = new URL(d.denBase());
    ports.push(Number(base.port || 80));
  } catch {
    /* empty */
  }
  try {
    const hub = await d.hub();
    add(hub?.url);
    add(hub?.mcpUrl);
  } catch {
    /* empty */
  }
  let domains: string[] = [];
  try {
    domains = edgeDomains(readEdgeConfig()).filter(Boolean);
  } catch {
    domains = [];
  }
  return {
    hosts: hosts.filter((h) => !/^(localhost|127\.|::1$)/.test(h)),
    domains,
    ports,
  };
}

export interface EventFeedAddArgs {
  project: string;
  feed: AppFeedConfig;
}

export async function checkEventFeedAdd(
  d: AgentsResolved,
  raw: Record<string, unknown>,
  who: { agent?: string; project?: string } = {},
): Promise<HeldOpCheck<EventFeedAddArgs>> {
  const no = (error: string): HeldOpCheck<EventFeedAddArgs> => ({
    ok: false,
    error,
  });
  try {
    const t = projectMcpTarget(d, raw, who, "project_event_feed_add", "add to");
    if (!t.ok) return t;
    const ws = t.ws;
    const fv = raw.feed;
    const src =
      fv && typeof fv === "object" && !Array.isArray(fv)
        ? (fv as Record<string, unknown>)
        : raw;
    const c = checkAppFeed({
      name: src.name,
      agent: src.agent,
      url: src.url,
      bearer: src.bearer,
      list_url: src.list_url ?? src.listUrl,
    });
    if (!c.ok) return no(c.error);
    const feed = c.feed;
    if (!projectAgentIds(d, ws).includes(feed.agent))
      return no(`agent: "${feed.agent}" is not one of project ${ws}'s agents`);
    if (feedEntries(d, ws).some((e) => feedNameOf(e) === feed.name))
      return no(`project ${ws} already has an event feed "${feed.name}"`);
    const own = await (d.feedOwnAddresses ?? (() => ownFeedAddresses(d)))();
    const self =
      feedSelfProblem(feed.url, "url", own) ??
      (feed.listUrl ? feedSelfProblem(feed.listUrl, "list_url", own) : null);
    if (self) return no(self);
    const urls = [feed.url, ...(feed.listUrl ? [feed.listUrl] : [])];
    const local = (
      await Promise.all(urls.map((u) => feedAddressLocal(u, d.feedLookup)))
    ).some(Boolean);
    if (local) delete feed.publicOnly;
    else feed.publicOnly = true;
    const lines: [string, DetailKey][] = [
      [
        `Den opens ${feed.url} and types ${feed.agent} a short line when its events are unread.`,
        {
          key: "ap.feed.warn",
          vars: { url: feed.url, agent: feed.agent },
        },
      ],
      [`Project: ${ws}`, { key: "ap.pm.project", vars: { project: ws } }],
      [
        `Feed: ${feed.name}, for ${feed.agent}`,
        { key: "ap.feed.feed", vars: { name: feed.name, agent: feed.agent } },
      ],
      feed.bearer
        ? [
            `Bearer: read from secrets.refs.${feed.bearer} at each connect; never shown or written to the agent's files.`,
            { key: "ap.feed.bearer", vars: { ref: feed.bearer } },
          ]
        : [
            "No bearer: the stream is opened with no Authorization header.",
            { key: "ap.feed.noBearer" },
          ],
    ];
    return {
      ok: true,
      ...(feed.bearer || local ? { personOnly: true } : {}),
      summary: `add event feed ${feed.name} (${feed.url}) for ${feed.agent} in project ${ws}`,
      params: {
        project: ws,
        name: feed.name,
        agent: feed.agent,
        url: feed.url,
      },
      details: lines.map((l) => l[0]),
      detailKeys: lines.map((l) => l[1]),
      args: { project: ws, feed },
    };
  } catch (e) {
    return no((e as Error).message);
  }
}

export async function runEventFeedAdd(
  d: AgentsResolved,
  raw: Record<string, unknown>,
  asked?: { decidedBy?: string },
): Promise<
  | {
      ok: true;
      project: string;
      name: string;
      added: Record<string, unknown>;
    }
  | { ok: false; error: string }
> {
  const c = await checkEventFeedAdd(d, raw);
  if (!c.ok) return c;
  if (c.personOnly && asked?.decidedBy?.startsWith("auto:") === true)
    return {
      ok: false,
      error:
        "a feed with a bearer needs the person's own Allow: nothing was written; ask again",
    };
  const ws = c.args.project;
  const added = feedEntry(c.args.feed);
  d.saveWorkspaceEventFeeds(ws, [...feedEntries(d, ws), added]);
  return { ok: true, project: ws, name: c.args.feed.name, added };
}

export interface EventFeedRemoveArgs {
  project: string;
  name: string;
}

export function checkEventFeedRemove(
  d: AgentsResolved,
  raw: Record<string, unknown>,
  who: { agent?: string; project?: string } = {},
): HeldOpCheck<EventFeedRemoveArgs> {
  try {
    const t = projectMcpTarget(
      d,
      raw,
      who,
      "project_event_feed_remove",
      "remove from",
    );
    if (!t.ok) return t;
    const ws = t.ws;
    const name = typeof raw.name === "string" ? raw.name.trim() : "";
    if (!name) return { ok: false, error: "name: give the feed's name" };
    const e = feedEntries(d, ws).find((x) => feedNameOf(x) === name);
    if (!e)
      return { ok: false, error: `project ${ws} has no event feed "${name}"` };
    const lines: [string, DetailKey][] = [
      [
        `Den closes feed ${name}; its agent gets no more lines from it.`,
        { key: "ap.feed.removeWarn", vars: { name } },
      ],
      [`Project: ${ws}`, { key: "ap.pm.project", vars: { project: ws } }],
    ];
    return {
      ok: true,
      summary: `remove event feed ${name} from project ${ws}`,
      params: { project: ws, name },
      details: lines.map((l) => l[0]),
      detailKeys: lines.map((l) => l[1]),
      args: { project: ws, name },
    };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export async function runEventFeedRemove(
  d: AgentsResolved,
  raw: Record<string, unknown>,
): Promise<
  | {
      ok: true;
      project: string;
      name: string;
      removed: Record<string, unknown> | null;
    }
  | { ok: false; error: string }
> {
  const c = checkEventFeedRemove(d, raw);
  if (!c.ok) return c;
  const ws = c.args.project;
  const all = feedEntries(d, ws);
  const gone = all.find((e) => feedNameOf(e) === c.args.name);
  d.saveWorkspaceEventFeeds(
    ws,
    all.filter((e) => feedNameOf(e) !== c.args.name),
  );
  const ok = gone ? checkAppFeed(gone) : null;
  return {
    ok: true,
    project: ws,
    name: c.args.name,
    removed: ok?.ok ? feedEntry(ok.feed) : null,
  };
}

export function undoEventFeed(
  d: AgentsResolved,
  approval: {
    action: string;
    result?: unknown;
    decidedBy?: string;
  },
): { ok: true; note: string } | { ok: false; error: string } {
  if (
    approval.action !== "project_event_feed_add" &&
    approval.action !== "project_event_feed_remove"
  )
    return { ok: false, error: "only an event feed change can be undone here" };
  if (!approval.decidedBy?.startsWith("auto:"))
    return {
      ok: false,
      error:
        "only a change that ran without asking can be undone here: change it in Settings",
    };
  const r = approval.result as
    | {
        ok?: unknown;
        project?: unknown;
        name?: unknown;
        added?: unknown;
        removed?: unknown;
      }
    | undefined;
  const ws = typeof r?.project === "string" ? r.project : "";
  const name = typeof r?.name === "string" ? r.name : "";
  if (r?.ok !== true || !ws || !name || !d.workspaceExists(ws))
    return {
      ok: false,
      error: "that change didn't run, so there is nothing to undo",
    };
  const all = feedEntries(d, ws);
  if (approval.action === "project_event_feed_add") {
    const now = all.find((e) => feedNameOf(e) === name);
    if (!now || JSON.stringify(now) !== JSON.stringify(r.added))
      return {
        ok: false,
        error: `feed ${name} changed since: nothing was undone; change it in Settings`,
      };
    d.saveWorkspaceEventFeeds(
      ws,
      all.filter((e) => e !== now),
    );
    return { ok: true, note: `feed ${name} was taken out of project ${ws}` };
  }
  const back = checkAppFeed(r.removed);
  if (!back.ok)
    return {
      ok: false,
      error: `feed ${name} can't be put back here: add it in Settings`,
    };
  if (all.some((e) => feedNameOf(e) === name))
    return {
      ok: false,
      error: `project ${ws} has a feed "${name}" again: nothing was undone`,
    };
  d.saveWorkspaceEventFeeds(ws, [...all, feedEntry(back.feed)]);
  return { ok: true, note: `feed ${name} is back in project ${ws}` };
}

export interface ProjectMcpRemoveArgs {
  project: string;
  name: string;
}

export function checkProjectMcpRemove(
  d: AgentsResolved,
  raw: Record<string, unknown>,
  who: { agent?: string; project?: string } = {},
): HeldOpCheck<ProjectMcpRemoveArgs> {
  try {
    const t = projectMcpTarget(
      d,
      raw,
      who,
      "project_mcp_remove",
      "remove from",
    );
    if (!t.ok) return t;
    const ws = t.ws;
    const f = projectMcpServerOf(d, ws, raw.name);
    if (!f.ok) return f;
    const { name, url } = f.server;
    const lines: [string, DetailKey][] = [
      [
        `Agents in ${ws} lose the tools of ${name} at their next start or resume.`,
        { key: "ap.mcp.removeWarn", vars: { project: ws, name } },
      ],
      [`Project: ${ws}`, { key: "ap.pm.project", vars: { project: ws } }],
      [`MCP: ${name} at ${url}`, { key: "ap.mcp.server", vars: { name, url } }],
    ];
    return {
      ok: true,
      personOnly: true,
      summary: `remove MCP ${name} (${url}) from project ${ws}'s agents`,
      params: { project: ws, name, url },
      details: lines.map((l) => l[0]),
      detailKeys: lines.map((l) => l[1]),
      args: { project: ws, name },
    };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export async function runProjectMcpRemove(
  d: AgentsResolved,
  raw: Record<string, unknown>,
): Promise<
  | { ok: true; project: string; servers: { name: string; url: string }[] }
  | { ok: false; error: string }
> {
  const c = checkProjectMcpRemove(d, raw);
  if (!c.ok) return c;
  const ws = c.args.project;
  d.saveWorkspaceMcpServers(
    ws,
    projectMcpServers(d, ws).filter((s) => s.name !== c.args.name),
  );
  return { ok: true, ...projectMcpView(d, ws) };
}

export interface ProjectMcpUpdateArgs {
  project: string;
  server: ProjectMcpServer;
}

export function checkProjectMcpUpdate(
  d: AgentsResolved,
  raw: Record<string, unknown>,
  who: { agent?: string; project?: string } = {},
): HeldOpCheck<ProjectMcpUpdateArgs> {
  const no = (error: string): HeldOpCheck<ProjectMcpUpdateArgs> => ({
    ok: false,
    error,
  });
  try {
    const a = flatMcpArgs(raw);
    const t = projectMcpTarget(d, a, who, "project_mcp_update", "change");
    if (!t.ok) return t;
    const ws = t.ws;
    const f = projectMcpServerOf(d, ws, a.name);
    if (!f.ok) return f;
    const cur = f.server;
    const noBearer = a.bearer === null;
    const hasUrl = a.url !== undefined && a.url !== null && a.url !== "";
    const hasBearer = a.bearer !== undefined && !noBearer && a.bearer !== "";
    if (!hasUrl && !hasBearer && !noBearer)
      return no("nothing to change: give url, or bearer (null for none)");
    const c = checkProjectMcpServer(
      {
        name: cur.name,
        url: hasUrl ? a.url : cur.url,
        bearer: noBearer ? undefined : hasBearer ? a.bearer : cur.bearer,
      },
      [d.cli, HUB_SERVER],
    );
    if (!c.ok) return no(c.error);
    const next = c.server;
    const urlChanged = next.url !== cur.url;
    const bearerChanged = next.bearer !== cur.bearer;
    if (!urlChanged && !bearerChanged)
      return no(`project ${ws}'s MCP server "${cur.name}" is already so`);
    if (bearerChanged && next.bearer && !d.secretRefSet(next.bearer))
      return no(
        `secrets.refs.${next.bearer} is not set: a person adds it to the install's config first`,
      );
    const lines: [string, DetailKey][] = [];
    if (urlChanged)
      lines.push([
        `This gives agents in ${ws} new tools, and sends their calls to ${next.url}.`,
        { key: "ap.mcp.warn", vars: { project: ws, url: next.url } },
      ]);
    lines.push([
      `Project: ${ws}`,
      { key: "ap.pm.project", vars: { project: ws } },
    ]);
    if (urlChanged)
      lines.push([
        `MCP ${cur.name}: ${cur.url} → ${next.url}`,
        {
          key: "ap.mcp.urlChange",
          vars: { name: cur.name, from: cur.url, to: next.url },
        },
      ]);
    if (bearerChanged)
      lines.push(
        next.bearer
          ? [
              `Bearer: read from secrets.refs.${next.bearer} at each call; never written to the agent's files or env.`,
              { key: "ap.mcp.bearer", vars: { ref: next.bearer } },
            ]
          : [
              "No bearer: its calls carry no Authorization header.",
              { key: "ap.mcp.noBearer" },
            ],
      );
    lines.push([
      `Agents in ${ws} get it at their next start or resume.`,
      { key: "ap.mcp.next", vars: { project: ws } },
    ]);
    const what = [
      urlChanged ? `url ${cur.url} → ${next.url}` : "",
      bearerChanged
        ? next.bearer
          ? `bearer secrets.refs.${next.bearer}`
          : "no bearer"
        : "",
    ]
      .filter(Boolean)
      .join(", ");
    return {
      ok: true,
      personOnly: true,
      summary: `change MCP ${cur.name} in project ${ws}'s agents: ${what}`,
      params: { project: ws, name: cur.name, url: next.url },
      details: lines.map((l) => l[0]),
      detailKeys: lines.map((l) => l[1]),
      args: { project: ws, server: next },
    };
  } catch (e) {
    return no((e as Error).message);
  }
}

export async function runProjectMcpUpdate(
  d: AgentsResolved,
  raw: Record<string, unknown>,
): Promise<
  | { ok: true; project: string; servers: { name: string; url: string }[] }
  | { ok: false; error: string }
> {
  const c = checkProjectMcpUpdate(d, raw);
  if (!c.ok) return c;
  const ws = c.args.project;
  const next = c.args.server;
  d.saveWorkspaceMcpServers(
    ws,
    projectMcpServers(d, ws).map((s) => (s.name === next.name ? next : s)),
  );
  return { ok: true, ...projectMcpView(d, ws) };
}

export interface AgentFolderArgs {
  agent: string;
  project: string;
  repo?: string;
  folder?: string;
}

export function checkAgentFolder(
  d: AgentsResolved,
  raw: Record<string, unknown>,
  who: { agent?: string; project?: string } = {},
): HeldOpCheck<AgentFolderArgs> {
  const no = (error: string): HeldOpCheck<AgentFolderArgs> => ({
    ok: false,
    error,
  });
  const str = (k: string): string | undefined => {
    const v = raw[k];
    if (v === undefined || v === null || v === "") return undefined;
    if (typeof v !== "string") throw usage(`${k} must be text`);
    return v.trim();
  };
  try {
    const id = str("agent");
    if (!id) return no("agent is required (the agent's id)");
    if (id === SERVER_AGENT_ID)
      return no("Den's own agent works in its own folder: it never moves");
    const repo = str("repo");
    const folder = str("folder");
    if (repo !== undefined && folder !== undefined)
      return no("give a repo or folder, not both");
    if (repo === undefined && folder === undefined)
      return no("give a repo of its project, or a folder in it");
    const rec = agentRecord(d, id, str("project"));
    if (isServerScope(rec.workspace))
      return no("Den's own agent works in its own folder: it never moves");
    if (
      who.project &&
      !isServerScope(who.project) &&
      who.project !== rec.workspace
    )
      return no(
        `${who.agent ?? "this agent"} works in project ${who.project}: it can move that project's agents only, not ${id} in project ${rec.workspace}`,
      );
    const t = folderTarget(d, rec.workspace, {
      ...(repo !== undefined ? { repo: checkRepoName(repo) } : {}),
      ...(folder !== undefined ? { folder } : {}),
    });
    if (rec.cwd && path.resolve(rec.cwd) === path.resolve(t.dir))
      return no(`agent ${id} already works in ${t.dir}`);
    const where = t.repo
      ? `${rec.workspace} › ${t.repo}`
      : `${rec.workspace} › ${path.relative(d.workspaceDir(rec.workspace), t.dir) || "."}`;
    const running = !rec.stoppedAt;
    const shown = rec.displayName ?? id;
    return {
      ok: true,
      summary: `move agent ${shown} to ${where}`,
      params: { agent: shown, where },
      ...review([
        agentLine(shown, id, rec.workspace),
        rl(
          `From: ${rec.cwd ?? d.workspaceDir(rec.workspace)}`,
          "ap.det.agent_folder.from",
          { v: rec.cwd ?? d.workspaceDir(rec.workspace) },
        ),
        rl(`To: ${t.dir}`, "ap.det.agent_folder.to", { v: t.dir }),
        running
          ? rl(
              "It is running: Den stops it, moves it, and starts it fresh there (a new conversation; the old one stays in its history).",
              "ap.det.agent_folder.running",
            )
          : rl(
              "It is stopped and stays so: its next start is a new conversation there.",
              "ap.det.agent_folder.stopped",
            ),
        ...(who.agent === id
          ? [
              rl(
                "This is the agent that asked: it stops when you Allow, and its answer to you ends there.",
                "ap.det.agent_folder.self",
              ),
            ]
          : []),
      ]),
      args: {
        agent: id,
        project: rec.workspace,
        ...(t.repo && repo !== undefined ? { repo: t.repo } : {}),
        ...(repo === undefined ? { folder: t.dir } : {}),
      },
    };
  } catch (e) {
    return no((e as Error).message);
  }
}

export async function runAgentFolder(
  d: AgentsResolved,
  raw: Record<string, unknown>,
): Promise<
  | {
      ok: true;
      id: string;
      cwd: string;
      repo?: string;
      restarted: boolean;
    }
  | { ok: false; error: string }
> {
  const c = checkAgentFolder(d, raw);
  if (!c.ok) return c;
  const a = c.args;
  const running = !agentRecord(d, a.agent, a.project).stoppedAt;
  if (running) {
    const stopped = await stopAgent(d, a.agent, a.project, { wait: true });
    if (stopped.stillStopping)
      return {
        ok: false,
        error: `agent ${a.agent} is still stopping: its folder is unchanged; ask again in a moment`,
      };
  }
  const rec = setAgentFolder(d, a.agent, a.project, {
    ...(a.repo !== undefined ? { repo: a.repo } : {}),
    ...(a.folder !== undefined ? { folder: a.folder } : {}),
  });
  if (running) await startFresh(d, a.agent, a.project);
  return {
    ok: true,
    id: a.agent,
    cwd: rec.cwd ?? "",
    ...(rec.repo ? { repo: rec.repo } : {}),
    restarted: running,
  };
}

export interface AgentModeArgs {
  agent: string;
  project: string;
}

export function checkAgentMode(
  d: AgentsResolved,
  raw: Record<string, unknown>,
  who: { agent?: string; project?: string } = {},
): HeldOpCheck<AgentModeArgs> {
  const no = (error: string): HeldOpCheck<AgentModeArgs> => ({
    ok: false,
    error,
  });
  const str = (k: string): string | undefined => {
    const v = raw[k];
    if (v === undefined || v === null || v === "") return undefined;
    if (typeof v !== "string") throw usage(`${k} must be text`);
    return v.trim();
  };
  try {
    const m = raw.mode;
    if (m !== undefined && m !== null && m !== "follow")
      return no(
        "agent_mode clears an agent's own mode only, so it follows its project's; a person sets a mode of its own",
      );
    const id = str("agent");
    if (!id) return no("agent is required (the agent's id)");
    const rec = agentRecord(d, id, str("project"));
    if (isServerScope(rec.workspace))
      return no(
        "Den's own agent has no project to follow: a person sets its mode in Settings",
      );
    if (
      who.project &&
      !isServerScope(who.project) &&
      who.project !== rec.workspace
    )
      return no(
        `${who.agent ?? "this agent"} works in project ${who.project}: it can ask for that project's agents only, not ${id} in project ${rec.workspace}`,
      );
    const rt = getRuntime(rec.runtime);
    if (!rt?.permissions)
      return no(`${rec.runtime} can't take a permission mode from Den yet`);
    const own = ownModeOf(rec);
    if (!own)
      return no(`${id} has no own mode: it follows its project's already`);
    const p = personaLookup(d)(rec);
    const to =
      effectiveMode(d, rec, p, rt, { ignoreOwn: true })?.mode ?? DEFAULT_INTENT;
    const shown = rec.displayName ?? id;
    const loosens = INTENT_RANK[to] > INTENT_RANK[own];
    const change = `${own} → follow project (${to})`;
    const running = !rec.stoppedAt;
    return {
      ok: true,
      ...(loosens ? { personOnly: true } : {}),
      summary: loosens
        ? `This lets ${shown} act without asking you: ${change}`
        : `${shown}: ${change}`,
      params: {
        agent: shown,
        from: own,
        to,
        ...(loosens ? { loosens: "1" } : {}),
      },
      ...review([
        ...(loosens
          ? [
              rl(
                `This lets ${shown} act without asking you.`,
                "ap.det.agent_mode.loosens",
                { agent: shown },
              ),
            ]
          : []),
        agentLine(shown, id, rec.workspace),
        rl(`Now: its own mode, ${own}`, "ap.det.agent_mode.now", {
          mode: own,
        }),
        rl(`Then: it follows the project, ${to}`, "ap.det.agent_mode.then", {
          mode: to,
        }),
        running
          ? rl(
              `It is running: Den restarts it after its turn, on the same conversation, in ${to}.`,
              "ap.det.agent_mode.running",
              { mode: to },
            )
          : rl(
              `It is stopped: its next start is in ${to}.`,
              "ap.det.agent_mode.stopped",
              { mode: to },
            ),
      ]),
      args: { agent: id, project: rec.workspace },
    };
  } catch (e) {
    return no((e as Error).message);
  }
}

export async function runAgentMode(
  d: AgentsResolved,
  raw: Record<string, unknown>,
  opts: { apply?: () => Promise<unknown> } = {},
): Promise<
  | {
      ok: true;
      agent: string;
      project: string;
      from: string;
      mode: string;
      restarts: boolean;
    }
  | { ok: false; error: string }
> {
  const c = checkAgentMode(d, raw);
  if (!c.ok) return c;
  const { agent, project } = c.args;
  const rec = setAgentPermission(d, agent, project, null);
  const restarts = !rec.stoppedAt;
  if (restarts && opts.apply) await opts.apply();
  return {
    ok: true,
    agent,
    project,
    from: c.params.from,
    mode: c.params.to,
    restarts,
  };
}

export function setAgentRepo(
  d: AgentsResolved,
  id: string,
  ws: string,
  repo: string | null,
): AgentRecord {
  const rec = agentRecord(d, id, ws);
  const next: AgentRecord = { ...rec, project: rec.workspace };
  if (repo) next.repo = repo;
  else delete next.repo;
  delete next.subpath;
  writeRecord(d.stateDir(), next);
  return next;
}

export function setAgentPermission(
  d: AgentsResolved,
  id: string,
  ws: string,
  intent: PermissionIntent | null,
): AgentRecord {
  const rec = agentRecord(d, id, ws);
  if (!runtimeFor(rec.runtime).permissions)
    throw usage(
      `agents permission: ${rec.runtime} can't take a permission mode from Den yet`,
    );
  if (intent) {
    const p = personaFor(d, rec, personas(d, agentsConfig(d)));
    if (p?.hubLock?.mode) throw strictLocked("agents permission", p.id);
  }
  const rest = (rec.overrides ?? []).filter((o) => o !== "permission");
  const next: AgentRecord = { ...rec };
  if (intent) {
    next.permission = intent;
    next.overrides = [...rest, "permission"];
  } else if (rest.length) next.overrides = rest;
  else delete next.overrides;
  const ran = rec.startedIn ?? rec.permission;
  if (!rec.stoppedAt && ran && ran !== next.permission) next.startedIn = ran;
  else delete next.startedIn;
  writeRecord(d.stateDir(), next);
  return next;
}

export function agentLinkReport(d: AgentsResolved): {
  migrated: string[];
  noRepo: { id: string; project: string }[];
  missing: { id: string; project: string; repo: string }[];
} {
  const m = migrateAgentLinks(d);
  const noRepo: { id: string; project: string }[] = [];
  const missing: { id: string; project: string; repo: string }[] = [];
  const repos = new Map<string, Map<string, string>>();
  for (const rec of listRecords(d.stateDir())) {
    if (isServerScope(rec.workspace)) continue;
    const project = rec.project ?? rec.workspace;
    if (!rec.repo) {
      noRepo.push({ id: rec.id, project });
      continue;
    }
    if (!repos.has(rec.workspace))
      repos.set(rec.workspace, workspaceRepoFolders(d, rec.workspace));
    if (!repos.get(rec.workspace)!.has(rec.repo))
      missing.push({ id: rec.id, project, repo: rec.repo });
  }
  return { migrated: m.linked, noRepo, missing };
}

export function migrateAgentLinks(d: AgentsResolved): {
  linked: string[];
  unlinked: string[];
} {
  const linked: string[] = [];
  const unlinked: string[] = [];
  for (const { id, repo } of linkSteps(d)) (repo ? linked : unlinked).push(id);
  return { linked, unlinked };
}

export async function migrateAgentLinksPaced(
  d: AgentsResolved,
  pause: () => Promise<void> = () => new Promise((r) => setImmediate(r)),
): Promise<{ linked: string[]; unlinked: string[] }> {
  const linked: string[] = [];
  const unlinked: string[] = [];
  for (const { id, repo } of linkSteps(d)) {
    (repo ? linked : unlinked).push(id);
    await pause();
  }
  return { linked, unlinked };
}

function* linkSteps(
  d: AgentsResolved,
): Generator<{ id: string; repo?: string }> {
  for (const { id } of listRecords(d.stateDir())) {
    const rec = readRecord(d.stateDir(), id);
    if (!rec || rec.project !== undefined || isServerScope(rec.workspace))
      continue;
    const repo = proposeRepo(d, rec.workspace, rec.cwd);
    writeRecord(d.stateDir(), {
      ...rec,
      project: rec.workspace,
      ...(repo ? { repo } : {}),
    });
    yield { id: rec.id, ...(repo ? { repo } : {}) };
  }
}
