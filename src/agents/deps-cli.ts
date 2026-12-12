import {
  type SessionsDeps,
  type Resolved,
  loadWorkspaces,
  resolveDeps,
} from "../sessions/sessions-command.js";
import {
  SETTINGS_LIMIT_BYTES,
  SETTINGS_TOO_LARGE,
  settingsBytes,
} from "../shared/agents/settings-size.js";
import {
  type PersonServer,
  personServerFor,
} from "../sign-in/person-server-cli.js";
import {
  type ResolvedAgentsConfig,
  readAgentsConfig,
  clearUserAgentSandbox,
  readMcpConfig,
  readServerAgentConfig,
  readDenConfig,
  shellPathTimeoutMs,
  configuredRuntimeBin,
  readUserConfig,
  configuredRuntimeCatalog,
  setUserRuntimeBin,
  userConfigPath,
} from "../shared/den-config.js";
import {
  type AgentSigning,
  resolveAgentSigning,
  signingReadFiles,
} from "../shared/agents/git-signing.js";
import {
  type ContextWatchSettings,
  contextWatchSettings,
} from "../shared/agents/context-watch.js";
import type { PermissionIntent } from "../shared/agents/permissions.js";
import type { CatalogEntry } from "../shared/agents/catalog.js";
import type { SecretsProvider, SecretRef } from "../secrets/stores/types.js";
import {
  type AccountSource,
  type PickDeps,
  pickAccount,
  firstAccount,
  accountRefName,
} from "../shared/agents/signin-accounts.js";
import { type ProcessRow, readProcesses } from "../shared/process/jobs.js";
import {
  type ProjectMcpServer,
  projectMcpHeadersHelper,
  parseProjectMcpServers,
} from "../shared/agents/project-mcp.js";
import type { FeedLookup, FeedOwnAddresses } from "../apps/feed-address.js";
import {
  type HubProjectLink,
  hubProjectOf,
} from "../hub-link/hub-project-link.js";
import {
  type SandboxWrap,
  type AgentSandboxInput,
  localProofDirs,
  sandboxFor,
  sandboxSetting,
  makeSessionTmp,
  defaultSessionTmpBase,
} from "../shared/agents/sandbox.js";
import type { RuntimeCopy } from "../shared/agents/runtime-search.js";
import { type AgentMcp, getRuntime } from "../shared/agents/runtimes.js";
import { projectHubLoop, hubLoopPrompt } from "../hub-link/hub-loop.js";
import { HUB_SERVER, hubTokenProblem } from "../hub-link/hub.js";
import { ACTOR_TOKEN_FILE_ENV } from "../sign-in/actor-token.js";
import { readWebPort } from "../edge/config.js";
import { DEFAULT_PORT } from "../shared/constants.js";
import { denWebBase } from "../edge/web-dial.js";
import {
  SERVER_AGENT_ID,
  isServerScope,
} from "../shared/agents/server-agent.js";
import { readRecord } from "../shared/agents/records.js";
import { serverSpec } from "../ui/mcp/connect.js";
import { getDistRoot } from "../shared/paths.js";
import * as path from "path";
import * as fs from "fs";
import { cliEntrypoint } from "../shared/engine.js";
import { edgeKeyDirs } from "../edge/key-dirs.js";
import { listOtherInstalls, registryDir } from "../shared/install-registry.js";
import {
  AUDIT_SET_ASIDE_DIR,
  AUDIT_SET_ASIDE_MARK,
} from "../logs-audit/audit-file.js";
import { gateDir } from "../gate/store.js";
import * as os from "os";
import { envKey, installLocationEnv } from "../shared/product.js";
import {
  PLAYWRIGHT_AUTH_DIR,
  REPO_SECRETS_FILE,
} from "../secrets/credential-paths.js";
import { writeSandboxNote } from "../shared/agents/sandbox-set.js";
import { projectRepoDirs } from "../projects/project-repo-dirs.js";
import {
  workspaceRuntimeBin,
  workspaceAgentPermission,
  setWorkspaceAgentPermission,
  setWorkspaceRuntimeBin,
  workspaceEntryRaw,
  workspaceMcpServersRaw,
  setWorkspaceMcpServers,
  workspaceEventFeedsRaw,
  setWorkspaceEventFeeds,
} from "../projects/environment-manager/workspaces.js";
import { peopleWebUrl } from "../shared/agent-links.js";
import { workspaceEnvAllowOf } from "./start-cli.js";
import { namedSecretRef } from "../secrets/stores/index.js";
import { unbindAgentHubToken } from "../hub-link/hub-agent-tokens.js";
import {
  agentSignInMode,
  readAgentToken,
  agentTokenRef,
  AGENT_TOKEN_REF_NAME,
  tokenStatusLine,
} from "../shared/agents/signin-token.js";

type FolderScope = (
  ws: string,
  cwd?: string,
) => { under: string[]; exact?: string[] };

export interface AgentsDeps extends SessionsDeps {
  server?: PersonServer;
  agentsConfig?: () => ResolvedAgentsConfig;
  forgetSandbox?: (id: string) => void;
  agentSandbox?: AgentSandboxFn;
  sessionTmp?: () => string | undefined;
  sessionTmpBase?: string;
  agentSigning?: (cwd: string) => AgentSigning | undefined;
  mcpNotReadFromOrg?: () => string[];
  distRoot?: () => string;
  serverAgentFolder?: () => string;
  workspaceDir?: (ws: string) => string;
  workspaceFolders?: FolderScope;
  workspaceNames?: () => string[];
  mcpServer?: () => { command: string[] | string; env: Record<string, string> };
  exitWatchMs?: number;
  stopWaitMs?: number;
  shellPathTimeoutSeconds?: () => number;
  runtimeBin?: (id: string) => unknown;
  workspaceRuntimeBin?: (ws: string, id: string) => unknown;
  workspacePermission?: (ws: string) => unknown;
  installPermission?: () => unknown;
  contextWatch?: () => ContextWatchSettings;
  saveWorkspacePermission?: (
    ws: string,
    intent: PermissionIntent | null,
  ) => void;
  userCatalog?: (taken: readonly string[]) => CatalogEntry[];
  saveRuntimeBin?: (
    scope: "global" | "workspace",
    ws: string | undefined,
    id: string,
    bin: string | null,
  ) => void;
  userConfigFile?: () => string;
  webUrl?: () => string | null;
  workspaceServices?: (ws: string) => { address: string; path: string }[];
  hub?: () => Promise<{
    url: string;
    token: string;
    allowTools?: boolean;
    mcpUrl?: string;
    inboxOnStop?: "nudge" | "off";
    deliveryLoop?: boolean;
  } | null>;
  hubProblem?: () => string | null;
  hubAgentToken?: (
    hub: { url: string; token: string },
    a: { id: string; name: string; workspace: string },
  ) => Promise<string | null>;
  hubAgentUnbind?: (id: string) => Promise<void>;
  signInStore?: (refName: string) => {
    provider: SecretsProvider;
    ref: SecretRef | null;
  };
  signInSource?: () => AccountSource | null;
  signInCapped?: (runtimeId: string, accountId: string) => boolean;
  processes?: () => ProcessRow[];
  workspaceRepos?: (ws: string) => string[];
  workspaceMcpServers?: (ws: string) => unknown;
  workspaceHubLoop?: (ws: string) => unknown;
  workspaceEnvAllow?: (ws: string) => unknown;
  saveWorkspaceMcpServers?: (ws: string, servers: ProjectMcpServer[]) => void;
  workspaceEventFeeds?: (ws: string) => unknown;
  saveWorkspaceEventFeeds?: (
    ws: string,
    feeds: Record<string, unknown>[],
  ) => void;
  feedLookup?: FeedLookup;
  feedOwnAddresses?: () => Promise<FeedOwnAddresses>;
  secretRefSet?: (name: string) => boolean;
  workspaceHubProject?: (ws: string) => HubProjectLink | null;
  denBase?: () => string;
}

export type AgentSandboxFn = (
  argv: string[],
  agentId: string,
  sessionTmp?: string,
) => SandboxWrap;

export interface AgentsResolved extends Resolved {
  server: PersonServer;
  agentsConfig: () => ResolvedAgentsConfig;
  forgetSandbox: (id: string) => void;
  agentSandbox: AgentSandboxFn;
  sessionTmp: () => string | undefined;
  sessionTmpBase: string;
  agentSigning: (cwd: string) => AgentSigning | undefined;
  mcpNotReadFromOrg: () => string[];
  distRoot: () => string;
  serverAgentFolder: () => string;
  workspaceDir: (ws: string) => string;
  workspaceFolders: FolderScope;
  workspaceNames: () => string[];
  mcpServer: () => { command: string[] | string; env: Record<string, string> };
  exitWatchMs: number;
  stopWaitMs: number;
  shellPathTimeoutSeconds: () => number;
  runtimeBin: (id: string) => unknown;
  workspaceRuntimeBin: (ws: string, id: string) => unknown;
  workspacePermission: (ws: string) => unknown;
  installPermission: () => unknown;
  contextWatch: () => ContextWatchSettings;
  saveWorkspacePermission: (
    ws: string,
    intent: PermissionIntent | null,
  ) => void;
  userCatalog: (taken: readonly string[]) => CatalogEntry[];
  saveRuntimeBin: NonNullable<AgentsDeps["saveRuntimeBin"]>;
  userConfigFile: () => string;
  webUrl: () => string | null;
  workspaceServices: (ws: string) => { address: string; path: string }[];
  hub: () => Promise<{
    url: string;
    token: string;
    allowTools?: boolean;
    mcpUrl?: string;
    inboxOnStop?: "nudge" | "off";
    deliveryLoop?: boolean;
  } | null>;
  workspaceRepos: (ws: string) => string[];
  workspaceHubLoop: (ws: string) => unknown;
  workspaceEnvAllow: (ws: string) => unknown;
  workspaceMcpServers: (ws: string) => unknown;
  saveWorkspaceMcpServers: (ws: string, servers: ProjectMcpServer[]) => void;
  workspaceEventFeeds: (ws: string) => unknown;
  saveWorkspaceEventFeeds: (
    ws: string,
    feeds: Record<string, unknown>[],
  ) => void;
  feedLookup?: FeedLookup;
  feedOwnAddresses?: () => Promise<FeedOwnAddresses>;
  secretRefSet: (name: string) => boolean;
  workspaceHubProject: (ws: string) => HubProjectLink | null;
  denBase: () => string;
  hubProblem: () => string | null;
  hubAgentToken: NonNullable<AgentsDeps["hubAgentToken"]>;
  hubAgentUnbind: NonNullable<AgentsDeps["hubAgentUnbind"]>;
  processes: () => ProcessRow[];
  agentSignIn: (
    tokenEnv: string | undefined,
    runtimeId?: string,
    folder?: string,
  ) => Promise<AgentSignIn>;
}

export interface AgentSignIn {
  env: Record<string, string>;
  warning?: string;
  account?: { id: string; label: string };
}

export const EXIT_WATCH_MS = 3000;
export const EXIT_POLL_MS = 100;
export const STOP_WAIT_MS = 5000;
export const EXIT_TAIL_LINES = 10;

export class AgentError extends Error {
  readonly status: number;
  readonly usage: boolean;
  readonly code?: string;
  readonly hints: string[];
  readonly running?: { id: string; sessionId: string };
  readonly job?: { minutes: number; command?: string };
  readonly quarantined?: QuarantinedRuntime;
  constructor(
    message: string,
    o: {
      status?: number;
      usage?: boolean;
      code?: string;
      hints?: string[];
      running?: { id: string; sessionId: string };
      job?: { minutes: number; command?: string };
      quarantined?: QuarantinedRuntime;
    } = {},
  ) {
    super(message);
    this.name = "AgentError";
    this.status = o.status ?? (o.usage ? 400 : 409);
    this.usage = o.usage ?? false;
    this.code = o.code;
    this.hints = o.hints ?? [];
    if (o.running) this.running = o.running;
    if (o.job) this.job = o.job;
    if (o.quarantined) this.quarantined = o.quarantined;
  }
}

export interface QuarantinedRuntime {
  runtime: string;
  name: string;
  path: string;
  dir: string;
  scope: "global" | "workspace";
  setting: string;
  others: RuntimeCopy[];
}

export const RUNTIME_QUARANTINED = "runtime_quarantined";

export const usage = (message: string, status = 400) =>
  new AgentError(message, { usage: true, status });
export const refused = (message: string, hints: string[] = [], status = 409) =>
  new AgentError(message, { status, hints });
export const assertSettingsFit = (
  files: Record<string, string> | undefined,
): void => {
  const bytes = settingsBytes(files);
  if (bytes > SETTINGS_LIMIT_BYTES)
    throw new AgentError(
      `the agent's settings file would be ${bytes} bytes; the runtime refuses one over ${SETTINGS_LIMIT_BYTES}`,
      {
        status: 409,
        code: SETTINGS_TOO_LARGE,
        hints: ["Run doctor to see which installs add the most rules."],
      },
    );
};
export const stillBusy = (message: string) =>
  new AgentError(message, { status: 409, code: "still_busy" });

let workspaceDirFn: ((ws: string) => string) | null = null;
let servicesFn: ((ws: string) => { address: string; path: string }[]) | null =
  null;
let foldersFn: FolderScope | null = null;
let reposFn: ((ws: string) => string[]) | null = null;
let namesFn: (() => string[]) | null = null;
export async function loadAgentWorkspaces(d: AgentsDeps): Promise<void> {
  await loadWorkspaces(d);
  if (d.workspaceDir || workspaceDirFn) return;
  const ws = await import("../projects/environment-manager/workspaces.js");
  const { getReposRoot } = await import("../shared/den-config.js");
  workspaceDirFn = (name) => {
    const cfg = ws.readWorkspacesFile().workspaces[name];
    if (!cfg) throw usage(`project "${name}" does not exist`, 404);
    return ws.resolveWorkspaceDir(name, cfg, getReposRoot());
  };
  namesFn = () => Object.keys(ws.readWorkspacesFile().workspaces ?? {});
  const lc = await import("../projects/environment-manager/local-checkout.js");
  foldersFn = (name, cwd) => {
    const cfg = ws.readWorkspacesFile().workspaces[name];
    if (!cfg) throw usage(`project "${name}" does not exist`, 404);
    return lc.agentProjectFolders(name, cfg, getReposRoot(), cwd);
  };
  servicesFn = (name) => {
    const cfg = ws.readWorkspacesFile().workspaces[name];
    return cfg ? lc.agentServiceFolders(name, cfg, getReposRoot()) : [];
  };
  const { projectRepos } = await import("../projects/project-repos.js");
  reposFn = projectRepos;
}

export async function agentHub(
  d: AgentsResolved,
  ws?: string,
): Promise<AgentMcp["hub"] | undefined> {
  const h = await d.hub().catch(() => null);
  if (!h) return undefined;
  const proxy = denHubProxy(d);
  let project = projectHubLoop(undefined);
  try {
    if (ws) project = projectHubLoop(d.workspaceHubLoop(ws));
  } catch {
    /* empty */
  }
  const loop = hubLoopPrompt(h.deliveryLoop !== false, project);
  return {
    name: HUB_SERVER,
    url: `${proxy}/mcp`,
    ...(loop ? { loop } : {}),
    allowTools: h.allowTools !== false,
    ...(h.inboxOnStop !== "off" ? { inboxBase: proxy } : {}),
    headersHelper: HUB_HEADERS_HELPER,
  };
}

export const HUB_HEADERS_HELPER = `printf '{"Authorization":"Bearer %s"}' "$(cat "$${ACTOR_TOKEN_FILE_ENV}")"`;

export function denHubProxy(d: Pick<AgentsResolved, "denBase">): string {
  return `${d.denBase().replace(/\/+$/, "")}/hub`;
}

export function defaultDenBase(): string {
  let port: number;
  try {
    port = readWebPort();
  } catch {
    port = DEFAULT_PORT;
  }
  return denWebBase(port);
}

export async function hubUpstream(
  d: AgentsResolved,
  who: { agentId: string; workspace: string; session: string },
): Promise<
  | {
      base: string;
      mcpUrl: string;
      headers: Record<string, string>;
    }
  | { refused: "agent_removed" | "agent_unreadable" }
  | null
> {
  const h = await d.hub().catch(() => null);
  if (!h) return null;
  const { hubHeaders } = await import("../hub-link/hub.js");
  let repos: string[] = [];
  try {
    repos = d.workspaceRepos(who.workspace);
  } catch {
    repos = [];
  }
  let name = who.agentId;
  let linked: string | undefined;
  const guarded = who.agentId !== SERVER_AGENT_ID;
  const check = (): "agent_removed" | "agent_unreadable" | null => {
    try {
      return readRecord(d.stateDir(), who.agentId) ? null : "agent_removed";
    } catch {
      return "agent_unreadable";
    }
  };
  try {
    const rec = readRecord(d.stateDir(), who.agentId);
    name = rec?.displayName || name;
    linked = rec?.project;
  } catch {
    /* empty */
  }
  if (guarded) {
    const no = check();
    if (no) return { refused: no };
  }
  const projectWs = [linked, who.workspace].find(
    (w): w is string => !!w && !isServerScope(w),
  );
  const own = await d
    .hubAgentToken(
      { url: h.url, token: h.token },
      { id: who.agentId, name, workspace: who.workspace },
    )
    .catch(() => null);
  if (guarded) {
    const no = check();
    if (no) return { refused: no };
  }
  return {
    base: h.url,
    mcpUrl: h.mcpUrl || `${h.url}/mcp`,
    headers: hubHeaders(own ?? h.token, {
      agent: name,
      agentId: who.agentId,
      session: who.session,
      workspace: who.workspace,
      repos,
      project: (() => {
        try {
          return projectWs
            ? (d.workspaceHubProject(projectWs)?.id ?? null)
            : null;
        } catch {
          return null;
        }
      })(),
    }),
  };
}

function defaultMcpServer(cli: string): {
  command: string[];
  env: Record<string, string>;
} {
  const s = serverSpec({
    cli,
    distRoot: getDistRoot(),
    nodeBinDir: path.dirname(process.execPath),
    platform: process.platform,
  });
  if (fs.existsSync(s.command)) return { command: [s.command], env: s.env };
  const e = cliEntrypoint();
  return { command: [e.command, ...e.args], env: s.env };
}

export function signingKeyRefusedDirs(
  stateDir: string,
  distRoot: string,
  env: NodeJS.ProcessEnv,
): string[] {
  const out = [...edgeKeyDirs(distRoot)];
  try {
    for (const o of listOtherInstalls(registryDir({ ...process.env, ...env }), {
      ownStateDir: stateDir,
      home: { ...process.env, ...env }.HOME,
    }))
      out.push(o.stateDir, ...o.edgeKeyDirs);
  } catch {
    /* empty */
  }
  return [...new Set(out)];
}

export function agentsMayReadTrail(
  cfg: { mode?: "personal" | "strict" },
  stateDir: string,
): boolean {
  return (
    cfg.mode === "personal" &&
    !!fs.lstatSync(
      path.join(stateDir, AUDIT_SET_ASIDE_DIR, AUDIT_SET_ASIDE_MARK),
      { throwIfNoEntry: false },
    )
  );
}

export function agentSandboxInput(o: {
  stateDir: string;
  distRoot: string;
  env: NodeJS.ProcessEnv;
  agentId: string;
  sockets?: string[];
  platform?: NodeJS.Platform;
  home?: string;
  readableFiles?: string[];
  sessionTmp?: string;
  trailReadable?: boolean;
  repoSecretFiles?: string[];
}): AgentSandboxInput {
  return {
    ...(o.sessionTmp ? { sessionTmp: o.sessionTmp } : {}),
    ...(o.trailReadable === true ? { trailReadable: true } : {}),
    stateDir: o.stateDir,
    distRoot: o.distRoot,
    gateDir: gateDir(o.env),
    agentId: o.agentId,
    env: o.env,
    socketsAllowed: o.sockets ?? [],
    ...(o.readableFiles?.length
      ? {
          readableFiles: o.readableFiles,
          keyRefusedDirs: signingKeyRefusedDirs(o.stateDir, o.distRoot, o.env),
        }
      : {}),
    ...(o.repoSecretFiles?.length
      ? { repoSecretFiles: o.repoSecretFiles }
      : {}),
    deniedDirs: [
      ...localProofDirs(
        o.env,
        o.platform ?? process.platform,
        o.home ?? os.homedir(),
        envKey("LOCAL_PROOF_DIR"),
      ),
      path.join(o.distRoot, PLAYWRIGHT_AUTH_DIR),
    ],
  };
}

export function resolveAgentsDeps(d: AgentsDeps): AgentsResolved {
  const base = resolveDeps(d);
  return withServerScope({
    ...base,
    server: d.server ?? personServerFor(base.stateDir()),
    agentsConfig: d.agentsConfig ?? (() => readAgentsConfig()),
    forgetSandbox:
      d.forgetSandbox ??
      ((id) => {
        clearUserAgentSandbox(id);
        writeSandboxNote(base.stateDir(), id, null);
      }),
    mcpNotReadFromOrg:
      d.mcpNotReadFromOrg ?? (() => readMcpConfig().notReadFromOrg ?? []),
    agentSigning:
      d.agentSigning ??
      ((cwd) =>
        resolveAgentSigning({
          git: (d.agentsConfig ?? (() => readAgentsConfig()))().git,
          stateDir: base.stateDir(),
          cwd,
          env: base.env,
        })),
    agentSandbox:
      d.agentSandbox ??
      ((argv, agentId, sessionTmp) =>
        sandboxFor(
          argv,
          agentSandboxInput({
            sessionTmp,
            stateDir: base.stateDir(),
            distRoot: (d.distRoot ?? getDistRoot)(),
            env: base.env,
            agentId,
            sockets: (d.agentsConfig ?? (() => readAgentsConfig()))()
              .sandboxSockets,
            readableFiles: signingReadFiles(
              (d.agentsConfig ?? (() => readAgentsConfig()))().git,
            ),
            trailReadable: agentsMayReadTrail(
              (d.agentsConfig ?? (() => readAgentsConfig()))(),
              base.stateDir(),
            ),
            repoSecretFiles: projectRepoDirs()
              .map((r) => path.join(r, REPO_SECRETS_FILE))
              .filter((f) => fs.existsSync(f)),
          }),
          {
            on: sandboxSetting(
              (d.agentsConfig ?? (() => readAgentsConfig()))(),
              agentId,
            ),
          },
        )),
    sessionTmp:
      d.sessionTmp ??
      (() =>
        makeSessionTmp(
          d.sessionTmpBase ?? defaultSessionTmpBase(base.stateDir()),
        )),
    sessionTmpBase: d.sessionTmpBase ?? defaultSessionTmpBase(base.stateDir()),
    distRoot: d.distRoot ?? getDistRoot,
    serverAgentFolder:
      d.serverAgentFolder ??
      (() =>
        readServerAgentConfig(readDenConfig(), (d.distRoot ?? getDistRoot)())
          .folder),
    workspaceDir:
      d.workspaceDir ??
      ((ws) => {
        if (!workspaceDirFn) throw new Error("projects not loaded");
        return workspaceDirFn(ws);
      }),
    workspaceFolders:
      d.workspaceFolders ??
      ((ws, cwd) => {
        if (d.workspaceDir) return { under: [d.workspaceDir(ws)] };
        if (!foldersFn) throw new Error("projects not loaded");
        return foldersFn(ws, cwd);
      }),
    workspaceNames: d.workspaceNames ?? (() => (namesFn ? namesFn() : [])),
    mcpServer: d.mcpServer ?? (() => defaultMcpServer(base.cli)),
    exitWatchMs: d.exitWatchMs ?? EXIT_WATCH_MS,
    stopWaitMs: d.stopWaitMs ?? STOP_WAIT_MS,
    shellPathTimeoutSeconds:
      d.shellPathTimeoutSeconds ?? (() => shellPathTimeoutMs() / 1000),
    runtimeBin: d.runtimeBin ?? ((id) => configuredRuntimeBin(id)),
    workspaceRuntimeBin:
      d.workspaceRuntimeBin ?? ((ws, id) => workspaceRuntimeBin(ws, id)),
    workspacePermission:
      d.workspacePermission ?? ((ws) => workspaceAgentPermission(ws)),
    installPermission:
      d.installPermission ?? (() => readUserConfig().agents?.default_mode),
    contextWatch:
      d.contextWatch ??
      (() => contextWatchSettings(readUserConfig().agent_context)),
    saveWorkspacePermission:
      d.saveWorkspacePermission ??
      ((ws, intent) => setWorkspaceAgentPermission(ws, intent)),
    userCatalog: d.userCatalog ?? ((taken) => configuredRuntimeCatalog(taken)),
    saveRuntimeBin:
      d.saveRuntimeBin ??
      ((scope, ws, id, bin) =>
        scope === "workspace" && ws
          ? setWorkspaceRuntimeBin(ws, id, bin)
          : setUserRuntimeBin(id, bin)),
    userConfigFile: d.userConfigFile ?? userConfigPath,
    webUrl: d.webUrl ?? (() => peopleWebUrl()),
    workspaceServices:
      d.workspaceServices ?? ((ws) => (servicesFn ? servicesFn(ws) : [])),
    hub: d.hub ?? defaultHub,
    workspaceRepos: d.workspaceRepos ?? ((ws) => (reposFn ? reposFn(ws) : [])),
    workspaceHubLoop: d.workspaceHubLoop ?? workspaceEntryRaw,
    workspaceEnvAllow: d.workspaceEnvAllow ?? workspaceEnvAllowOf,
    workspaceMcpServers:
      d.workspaceMcpServers ?? ((ws) => workspaceMcpServersRaw(ws)),
    saveWorkspaceMcpServers:
      d.saveWorkspaceMcpServers ??
      ((ws, servers) => setWorkspaceMcpServers(ws, servers)),
    workspaceEventFeeds:
      d.workspaceEventFeeds ?? ((ws) => workspaceEventFeedsRaw(ws)),
    saveWorkspaceEventFeeds:
      d.saveWorkspaceEventFeeds ??
      ((ws, feeds) => setWorkspaceEventFeeds(ws, feeds)),
    ...(d.feedLookup ? { feedLookup: d.feedLookup } : {}),
    ...(d.feedOwnAddresses ? { feedOwnAddresses: d.feedOwnAddresses } : {}),
    secretRefSet: d.secretRefSet ?? ((name) => namedSecretRef(name) !== null),
    workspaceHubProject: d.workspaceHubProject ?? ((ws) => hubProjectOf(ws)),
    denBase: d.denBase ?? defaultDenBase,
    hubProblem: d.hubProblem ?? (() => hubTokenProblem()),
    hubAgentToken: d.hubAgentToken ?? (async () => null),
    hubAgentUnbind:
      d.hubAgentUnbind ??
      ((id) => unbindAgentHubToken(base.stateDir, d.hub ?? defaultHub, id)),
    processes: d.processes ?? readProcesses,
    agentSignIn: (tokenEnv, runtimeId, folder) =>
      agentSignInEnv(
        tokenEnv,
        base.env,
        base.stateDir(),
        base.cli,
        d.signInStore,
        runtimeId,
        {
          ...(folder !== undefined ? { folder } : {}),
          source: d.signInSource?.() ?? null,
          ...(d.signInCapped ? { capped: d.signInCapped } : {}),
        },
      ),
  });
}

export async function agentSignInEnv(
  tokenEnv: string | undefined,
  env: NodeJS.ProcessEnv,
  stateDir: string,
  cli: string,
  store?: (refName: string) => {
    provider: SecretsProvider;
    ref: SecretRef | null;
  },
  runtimeId = "den-claude",
  pick: Pick<PickDeps, "folder" | "source" | "capped"> = {},
): Promise<AgentSignIn> {
  if (!tokenEnv || agentSignInMode(env, stateDir) !== "token")
    return { env: {} };
  const { picked, misses } = await pickAccount({
    ...pick,
    stateDir,
    runtimeId,
    read: (name) => {
      const s = store?.(name);
      return readAgentToken(
        s
          ? { provider: () => s.provider, ref: () => s.ref }
          : { ref: () => agentTokenRef(undefined, undefined, name) },
      );
    },
  });
  if (picked)
    return {
      env: { [tokenEnv]: picked.token },
      account: { id: picked.account.id, label: picked.label },
    };
  const acct = firstAccount(stateDir, runtimeId);
  const refName = accountRefName(runtimeId, acct.id);
  const reason = misses.find((m) => m.id === acct.id)?.reason;
  const r = { reason: reason ?? "not set" };
  const how =
    refName === AGENT_TOKEN_REF_NAME
      ? undefined
      : acct.id !== "1"
        ? {
            make:
              getRuntime(runtimeId)?.catalog?.signIn?.command ??
              "its sign-in command",
            set: "`{cli} agents accounts set-token {id}`"
              .replace("{cli}", cli)
              .replace(
                "{id}",
                acct.id +
                  (runtimeId === "den-claude" ? "" : ` --runtime ${runtimeId}`),
              ),
          }
        : {
            make:
              getRuntime(runtimeId)?.catalog?.signIn?.command ??
              "its sign-in command",
            set: `set secrets.refs.${refName} in your user.yml`,
          };
  return {
    env: {},
    warning: `⚠ ${tokenStatusLine({ mode: "token", configured: r.reason !== "not set", stored: false, setAt: null, ageDays: null, old: false, warnDays: 0, store: "", ...(r.reason ? { reason: r.reason } : {}) }, cli, undefined, how).text}`,
  };
}

export async function defaultHub(): Promise<{
  url: string;
  token: string;
  allowTools: boolean;
  mcpUrl: string;
  inboxOnStop: "nudge" | "off";
  deliveryLoop: boolean;
} | null> {
  const { readHubConfig, readHubToken } = await import("../hub-link/hub.js");
  let cfg;
  try {
    cfg = readHubConfig();
  } catch {
    return null;
  }
  if (!cfg) return null;
  const token = await readHubToken(cfg);
  return token
    ? {
        url: cfg.url,
        token,
        allowTools: cfg.allowTools,
        mcpUrl: cfg.mcpUrl,
        inboxOnStop: cfg.inboxOnStop,
        deliveryLoop: cfg.deliveryLoop,
      }
    : null;
}

function withServerScope(r: AgentsResolved): AgentsResolved {
  return {
    ...r,
    workspaceExists: (ws) => isServerScope(ws) || r.workspaceExists(ws),
    workspaceDir: (ws) =>
      isServerScope(ws) ? r.serverAgentFolder() : r.workspaceDir(ws),
    workspaceFolders: (ws, cwd) =>
      isServerScope(ws)
        ? { under: [r.serverAgentFolder()] }
        : r.workspaceFolders(ws, cwd),
    workspaceRuntimeBin: (ws, id) =>
      isServerScope(ws) ? undefined : r.workspaceRuntimeBin(ws, id),
  };
}

export function agentMcp(
  d: AgentsResolved,
  ws: string,
  id: string,
  grants: string[],
): AgentMcp {
  const server = d.mcpServer();
  const bin = Array.isArray(server.command) ? server.command : [server.command];
  return {
    name: d.cli,
    command: [
      ...bin,
      "mcp",
      "--workspace",
      ws,
      "--actor",
      `agent:${id}`,
      ...grants.flatMap((g) => ["--grant", g]),
    ],
    env: { ...installLocationEnv(d.env), ...server.env },
    scope: ws,
    ...(() => {
      const extra = projectMcpServers(d, ws).map((s) => ({
        name: s.name,
        url: s.url,
        ...(s.bearer
          ? {
              headersHelper: projectMcpHeadersHelper(
                bin,
                { ...installLocationEnv(d.env), ...server.env },
                s.name,
              ),
            }
          : {}),
      }));
      return extra.length ? { extra } : {};
    })(),
  };
}

export function projectMcpServers(
  d: Pick<AgentsResolved, "workspaceMcpServers" | "cli">,
  ws: string,
): ProjectMcpServer[] {
  if (isServerScope(ws)) return [];
  let raw: unknown;
  try {
    raw = d.workspaceMcpServers(ws);
  } catch {
    return [];
  }
  return parseProjectMcpServers(raw, [d.cli, HUB_SERVER]).servers;
}
