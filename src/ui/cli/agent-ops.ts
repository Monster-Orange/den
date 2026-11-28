import type { RestartQueue } from "../../shared/agents/restart-queue.js";
import {
  AUDIT_SET_ASIDE_DIR,
  AUDIT_SET_ASIDE_MARK,
} from "../../shared/audit-file.js";
import { readActivity } from "../../shared/agents/activity.js";
import {
  denToolsOld,
  type DenToolsOld,
} from "../../shared/agents/den-tools-version.js";
import { auditVia } from "../../shared/test-person.js";
import {
  addressBriefLine,
  addressNotSetNote,
  agentLinks,
  agentPagePath,
  peopleAddress,
  peopleWebUrl,
  type AgentLinks,
} from "../../shared/agent-links.js";
import {
  line as rl,
  reviewLines as review,
  type DetailKey,
  type ReviewLine,
} from "../../shared/review-lines.js";
import {
  agentOrderOf,
  inAgentOrder,
  moveInOrder,
  setAgentOrder,
  type AgentMove,
} from "../../shared/agents/order.js";
import {
  psCommandLine,
  runningIntent,
  type CommandLineOf,
} from "../../shared/agents/running-mode.js";
import {
  inputLineEmpty,
  plainTerminalText,
  trustAnswerKey,
  promptOnScreen,
  trustPromptIn,
  typingCheck,
  type TypingCheck,
} from "../../shared/agents/trust-prompt.js";
import {
  clearDraft,
  clearDraftSeenEmpty,
  draftPending,
} from "../../shared/agents/draft-input.js";
import {
  resolveMode,
  type EffectiveMode,
  type ModeSource,
} from "../../shared/agents/effective-mode.js";
import {
  hubProjectOf,
  type HubProjectLink,
} from "../../shared/hub/hub-project-link.js";
import { resolveWorkspaceInput } from "../../shared/environment-manager/workspaces.js";
import { readEdgeConfig, readWebPort } from "../../shared/edge/config.js";
import { edgeDomains } from "../../shared/edge/render.js";
import {
  feedAddressLocal,
  feedSelfProblem,
  type FeedLookup,
  type FeedOwnAddresses,
} from "../../shared/agents/feed-address.js";
import { edgeKeyDirs, narrowEdgeDirs } from "../../shared/edge/key-dirs.js";
import {
  PLAYWRIGHT_AUTH_DIR,
  REPO_SECRETS_FILE,
} from "../../shared/credential-paths.js";
import { projectRepoDirs } from "../../shared/project-repo-dirs.js";
import {
  listOtherInstalls,
  registerInstall,
  registryDir,
} from "../../shared/install-registry.js";
import { DEFAULT_PORT } from "../../shared/constants.js";
import { writeApiOnlyRules } from "../../shared/agents/api-only.js";
import { hookCallSettings } from "../../shared/agents/guardrails/hook-call.js";
import {
  INHERIT,
  SUBAGENT_DEFAULTS,
  effectiveSubagentModel,
  orgModelFrom,
  type SubagentModelFrom,
} from "../../shared/agents/subagents.js";
import {
  HELPER_DEFAULTS,
  HELPERS_READ_ONLY_NOTE,
  type Helper,
  type HelperSettings,
  type HelperTranscript,
} from "../../shared/agents/helpers.js";
import {
  isEnded,
  readClearedAt,
  splitCleared,
  writeClearedAt,
} from "../../shared/agents/helpers-cleared.js";
import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import {
  AGENTS_RESERVED_KEYS,
  configuredRuntimeBin,
  shellPathTimeoutMs,
  configuredRuntimeCatalog,
  readAgentsConfig,
  readMcpConfig,
  readDenConfig,
  readServerAgentConfig,
  RESTART_WAIT_MINUTES_DEFAULT,
  ROTATION_WAIT_MINUTES_DEFAULT,
  UNASKED_EXIT_WINDOW_MINUTES_DEFAULT,
  readUserConfig,
  clearUserAgentSandbox,
  setUserRuntimeBin,
  userConfigPath,
  type ResolvedAgentsConfig,
} from "../../shared/den-config.js";
import {
  newAgentSandboxOff,
  personalNoSandbox,
  SANDBOX_OFF_SINCE_ASK,
  writeSandboxNote,
} from "../../shared/agents/sandbox-set.js";
import {
  contextTokensFor,
  contextWatchSettings,
  type ContextWatchSettings,
  instructionCheck,
  instructionWarning,
  writeInstructionCheck,
} from "../../shared/agents/context-watch.js";
import {
  setWorkspaceRuntimeBin,
  workspaceBinKey,
  workspaceRuntimeBin,
  workspaceAgentPermission,
  setWorkspaceAgentPermission,
  workspacePermissionKey,
  workspaceMcpServersRaw,
  workspaceEntryRaw,
  setWorkspaceMcpServers,
  setWorkspaceEventFeeds,
  workspaceEventFeedsRaw,
} from "../../shared/environment-manager/workspaces.js";
import {
  checkAppFeed,
  type AppFeedConfig,
} from "../../shared/agents/app-feeds.js";
import { hubLoopPrompt, projectHubLoop } from "../../shared/hub/hub-loop.js";
import { namedSecretRef } from "../../shared/secrets/index.js";
import {
  checkProjectMcpServer,
  parseProjectMcpServers,
  projectMcpHeadersHelper,
  type ProjectMcpServer,
} from "../../shared/agents/project-mcp.js";
import {
  BUILTIN_CATALOG,
  type CatalogEntry,
} from "../../shared/agents/catalog.js";
import { checkRuntimeBin } from "../../shared/agents/catalog-runtime.js";
import {
  agentSessionName,
  peerSessionName,
} from "../../shared/agents/session-name.js";
import { cliEntrypoint } from "../../shared/engine.js";
import { engineVersion, getDistRoot } from "../../shared/paths.js";
import {
  operatorStubArgv,
  operatorStubEnv,
} from "../../shared/test-operator.js";
import { NotificationStore } from "../../shared/notifications.js";
import { auditConfig } from "../../shared/config-audit.js";
import { checkHandoff } from "../../shared/agents/handoff.js";
import { envKey, installLocationEnv, product } from "../../shared/product.js";
import {
  isFromBefore,
  LEGACY_SANDBOX_REASON,
  sandboxSetByPerson,
} from "../../shared/agents/sandbox-rollout.js";
import * as os from "os";
import {
  agentSkillPacks,
  readSkillPacksConfig,
  SKILL_PACK_RUNTIMES,
} from "../../shared/skill-packs/launch.js";
import { SKILL_PACK_CACHE } from "../../shared/skill-packs/build.js";
import { announceDir, listAnnounced } from "../../shared/test-install-grant.js";
import { redactSecrets } from "../../shared/redact.js";
import {
  loadPersonas,
  serverPersona,
  resolvePackDirs,
  type Persona,
} from "../../shared/agents/personas.js";
import {
  checkModelChoice,
  checkPersonaInput,
  deleteLocalPersona,
  localPersonaExists,
  localPersonasDir,
  newPersonaId,
  PERSONA_KEYS,
  projectPersonaFile,
  writeProjectPersona,
  PersonaInputError,
  writeLocalPersona,
  type PersonaInput,
} from "../../shared/agents/persona-store.js";
import {
  categoryRegistry,
  roleRegistry,
  rolePreset,
  type Category,
  type RoleTemplate,
} from "../../shared/agents/roles.js";
import {
  checkCommands,
  checkIntent,
  DEFAULT_INTENT,
  intentOf,
  type PermissionIntent,
} from "../../shared/agents/permissions.js";
import { softNewlineSeq } from "../../shared/agents/catalog.js";
import {
  AGENT_ID_RE,
  agentFilesDir,
  listRecords,
  listRemovedRecords,
  purgeRemoved,
  readRecord,
  removeRecord,
  restoreRecord,
  writeRecord,
  checkDisplayName,
  nameSlug,
  writeRuntimeFiles,
  type AgentRecord,
  type Override,
} from "../../shared/agents/records.js";
import {
  allowedFor as envAllowedFor,
  checkProjectEnvAllow,
  defaultEnvHold,
  envHoldScript,
  envMaskArgs,
  ENV_HOLD_FILE,
  type EnvHoldSettings,
} from "../../shared/agents/env-hold.js";
import {
  envHoldMark,
  holdOnAtStart,
} from "../../shared/agents/env-hold-rollout.js";
import {
  agentSessionEnv,
  DEFAULT_RUNTIME_ID,
  getRuntime,
  LaunchError,
  runtimeIds,
  syncConfiguredRuntimes,
  type AgentMcp,
  type LaunchInput,
  type LaunchOutput,
  type Runtime,
} from "../../shared/agents/runtimes.js";
import { AGENT_ACTOR_ENV } from "../../shared/sessions/env.js";
import {
  agentGitEnv,
  resolveAgentSigning,
  signingKeyAddLine,
  signingReadFiles,
  type AgentSigning,
} from "../../shared/agents/git-signing.js";
import {
  mcpLoadFailures,
  noteHubMcpInit,
  type McpLoadFailure,
} from "../../shared/agents/hub-mcp-connect.js";
import type {
  RuntimeDetect,
  RuntimeModel,
  RuntimePermissions,
} from "../../shared/agents/runtime.js";
import {
  inScope,
  OPEN_ELSEWHERE_MESSAGE,
  openElsewhere,
  type RuntimeConversation,
} from "../../shared/agents/conversations.js";
import { openInMessage } from "../../shared/agents/open-check.js";
import {
  OVERRIDE_SCOPES,
  readRotateFile,
  resolveRotate,
  ROTATE_DEFAULTS,
  setRotateValue,
  sourceText,
  type OrgRotate,
  type OverrideScope,
  type RotateFile,
  type RotateValues,
} from "../../shared/agents/rotate-settings.js";
import {
  archiveHandoff,
  clearWaiting,
  keepConversation,
  noteAsked,
  noteLeftAsked,
  noteLeftRunning,
  noteWaiting,
  type LeftRunning,
  noteFellBack,
  rotationInstruction,
  syncAfter,
  handoffFile,
  handoffPrompt,
  keptHandoffOf,
  launchRotation,
  newestHandoff,
  readHandoff,
  readRotation,
  resumeHandoffPrompt,
  writeRotation,
  reasonText,
  rotationInfo,
  type RelaunchReason,
  type RotationEntry,
  type RotationInfo,
  type RotationPolicy,
} from "../../shared/agents/rotation.js";
import {
  binSettingKey,
  ensureInteractivePath,
  installVersion,
  interactivePathAsked,
  runtimeVersion,
  type BinSetting,
  type BinSource,
  type RuntimeCopy,
} from "../../shared/agents/runtime-search.js";
import { WORKSPACE_NAME_RE } from "../../shared/agent-actor.js";
import {
  SERVER_AGENT_ID,
  SERVER_PERSONA_ID,
  isServerScope,
} from "../../shared/agents/server-agent.js";
import {
  bindActorSession,
  mintActorToken,
  ACTOR_TOKEN_FILE_ENV,
  removeActorTokenFile,
  revokeActorToken,
  revokeAgentTokens,
  writeActorTokenFile,
} from "../../shared/actor-token.js";
import { HostError, type HostClient } from "../../shared/sessions/client.js";
import {
  AgentLockBusy,
  LOCK_WAIT_MINUTES_DEFAULT,
  withAgentLock,
} from "../../shared/agents/agent-lock.js";
import { DEN_PTY_ID } from "../../shared/sessions/den-pty.js";
import { inWorkspace, sessionName } from "../../shared/sessions/names.js";
import type { SessionInfo } from "../../shared/sessions/types.js";
import { serverSpec } from "../mcp/connect.js";
import { HUB_SERVER, hubTokenProblem } from "../../shared/hub.js";
import {
  noteHubUnbindFailed,
  unbindAgentHubToken,
} from "../../shared/hub-agent-tokens.js";
import {
  jobCommandOf,
  jobsUnder,
  readProcesses,
  type ProcessRow,
} from "../../shared/process/jobs.js";
import {
  contractInfo,
  loadWorkspaces,
  resolveDeps,
  state,
  withClient,
  type Resolved,
  type SessionsDeps,
} from "./sessions-command.js";
import { denWebBase } from "../../shared/web/web-dial.js";
import { personServerFor, type PersonServer } from "./person-server.js";
import type { SecretRef, SecretsProvider } from "../../shared/secrets/types.js";
import {
  type AgentSandboxInput,
  localProofDirs,
  defaultSessionTmpBase,
  makeSessionTmp,
  removeSessionTmp,
  sandboxFor,
  sandboxRequired,
  sandboxSetting,
  type SandboxWrap,
} from "../../shared/agents/sandbox.js";
import { gateDir } from "../../shared/gates/store.js";
import { projectAgentCap } from "../../shared/agents/project-cap.js";
import {
  AGENT_TOKEN_REF_NAME,
  agentSignInMode,
  agentTokenRef,
  readAgentToken,
  tokenStatusLine,
} from "../../shared/agents/signin-token.js";
import {
  accountRefName,
  firstAccount,
  pickAccount,
  type AccountSource,
  type PickDeps,
} from "../../shared/agents/signin-accounts.js";
import { personTimeZone } from "../../shared/time-zone.js";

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
  workspaceFolders?: (ws: string) => { under: string[]; exact?: string[] };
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
  workspaceFolders: (ws: string) => { under: string[]; exact?: string[] };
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
const EXIT_POLL_MS = 100;
export const STOP_WAIT_MS = 5000;
const EXIT_TAIL_LINES = 10;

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

const usage = (message: string, status = 400) =>
  new AgentError(message, { usage: true, status });
const refused = (message: string, hints: string[] = [], status = 409) =>
  new AgentError(message, { status, hints });
const stillBusy = (message: string) =>
  new AgentError(message, { status: 409, code: "still_busy" });

let workspaceDirFn: ((ws: string) => string) | null = null;
let servicesFn: ((ws: string) => { address: string; path: string }[]) | null =
  null;
let foldersFn: ((ws: string) => { under: string[]; exact?: string[] }) | null =
  null;
let reposFn: ((ws: string) => string[]) | null = null;
let namesFn: (() => string[]) | null = null;
export async function loadAgentWorkspaces(d: AgentsDeps): Promise<void> {
  await loadWorkspaces(d);
  if (d.workspaceDir || workspaceDirFn) return;
  const ws = await import("../../shared/environment-manager/workspaces.js");
  const { getReposRoot } = await import("../../shared/den-config.js");
  workspaceDirFn = (name) => {
    const cfg = ws.readWorkspacesFile().workspaces[name];
    if (!cfg) throw usage(`project "${name}" does not exist`, 404);
    return ws.resolveWorkspaceDir(name, cfg, getReposRoot());
  };
  namesFn = () => Object.keys(ws.readWorkspacesFile().workspaces ?? {});
  foldersFn = (name) => {
    const cfg = ws.readWorkspacesFile().workspaces[name];
    if (!cfg) throw usage(`project "${name}" does not exist`, 404);
    return ws.conversationFolders(name, cfg, getReposRoot());
  };
  const { readCatalog } =
    await import("../../shared/environment-manager/catalog.js");
  servicesFn = (name) => {
    const cfg = ws.readWorkspacesFile().workspaces[name];
    if (!cfg) return [];
    return ws
      .listWorkspaceServices(cfg, readCatalog(), name)
      .map((r) => ({ address: r.address, path: r.repoPath }));
  };
  const { projectRepos } = await import("../../shared/project-repos.js");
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

function defaultDenBase(): string {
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
  const { hubHeaders } = await import("../../shared/hub.js");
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

function signingKeyRefusedDirs(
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
      ((ws) => {
        if (d.workspaceDir) return { under: [d.workspaceDir(ws)] };
        if (!foldersFn) throw new Error("projects not loaded");
        return foldersFn(ws);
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

async function defaultHub(): Promise<{
  url: string;
  token: string;
  allowTools: boolean;
  mcpUrl: string;
  inboxOnStop: "nudge" | "off";
  deliveryLoop: boolean;
} | null> {
  const { readHubConfig, readHubToken } = await import("../../shared/hub.js");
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
    workspaceFolders: (ws) =>
      isServerScope(ws)
        ? { under: [r.serverAgentFolder()] }
        : r.workspaceFolders(ws),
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


export interface AgentRow {
  agent: string;
  personaNewer?: { version: string; hash: string };
  displayName?: string;
  subagentModel?: string;
  subagentModelFrom?: SubagentModelFrom;
  sessionTitle?: string;
  persona?: string;
  runtime?: string;
  model?: string;
  version?: string;
  permission?: PermissionIntent;
  allow?: string[];
  overrides?: Override[];
  newer?: string;
  workspace?: string;
  cwd?: string;
  state: string;
  startedAt?: string;
  resumable: boolean;
  personaChange?: boolean;
  noResume?: string;
  stoppedAt?: string;
  endedAt?: string;
  interruptedAt?: string;
  restartFailed?: { at: string; why: string; relaunchTried?: boolean };
  handoffOnFile?: boolean;
  trustWait?: boolean;
  trustDeclined?: boolean;
  autoResume?: boolean;
  resumeOnRestart?: boolean;
  resumesOnRestart?: boolean;
  signIn?: string;
  outcome?: AgentRecord["outcome"];
  usage?: AgentRecord["usage"];
  rotation?: RotationInfo;
  rotations?: number;
  lastRotation?: RotationEntry;
  session?: SessionInfo;
  mcpStale?: McpStale;
  mcpFailed?: McpLoadFailure[];
  outside?: boolean;
  helpers?: {
    running: number;
    idle: number;
    ended: number;
    total: number;
    cleared: number;
    activeCount: number;
    active: Helper[];
  };
}

export function rowState(
  rec: AgentRecord | undefined,
  s?: SessionInfo,
): string {
  if (s && !s.exited)
    return rec?.stoppedAt && rec.stoppedAt >= s.startedAt
      ? "stopping"
      : "running";
  if (rec?.stoppedAt) return "stopped";
  if (rec?.restartFailed) return "interrupted";
  if (rec?.endedAt)
    return rec.exitCode === undefined ? "exited" : `exited (${rec.exitCode})`;
  if (s && s.exitCode !== undefined) return state(s);
  return "interrupted";
}

export function isStoppedState(st: string): boolean {
  return st !== "running" && st !== "stopping";
}

export function resumeRefusal(rec: AgentRecord): string | null {
  const rt = getRuntime(rec.runtime);
  if (!rt?.resume) return `${rec.runtime} can't resume a conversation`;
  if (!rec.resumeToken) return `${rec.id} has no conversation to resume`;
  return null;
}

function canResume(rec: AgentRecord, st: string): boolean {
  return isStoppedState(st) && resumeRefusal(rec) === null;
}

export function rotatedRefusal(rec: AgentRecord, r: RotationInfo): string {
  return `${rec.id} rotated (${reasonText(r.due!, r.compactions)}): relaunch it from its handoff`;
}

export function agentRows(
  sessions: SessionInfo[],
  records: AgentRecord[] = [],
  stateDir?: string,
  policyOf?: (rec: AgentRecord) => RotationPolicy | undefined,
): AgentRow[] {
  const bySession = new Map(records.map((r) => [r.session.id, r]));
  const rows: AgentRow[] = [];
  const shown = new Set<string>();
  const row = (rec: AgentRecord, s?: SessionInfo): AgentRow => {
    const st = rowState(rec, s);
    const rot = stateDir ? rotationInfo(stateDir, rec, policyOf?.(rec)) : null;
    const resumable =
      canResume(rec, st) && !(rot?.ready && rot.onDue !== "off");
    const why =
      isStoppedState(st) && !resumable
        ? (resumeRefusal(rec) ?? (rot?.ready ? rotatedRefusal(rec, rot) : null))
        : null;
    const named = stateDir ? agentSessionName(rec, stateDir) : undefined;
    return {
      agent: rec.id,
      ...recordFields(rec),
      ...(named ? { sessionTitle: named } : {}),
      state: st,
      startedAt: s?.startedAt ?? rec.startedAt,
      resumable,
      ...(!(rot?.ready && rot.onDue !== "off") && !personaChangeRefusal(rec)
        ? { personaChange: true }
        : {}),
      ...(why ? { noResume: why } : {}),
      ...(rec.stoppedAt ? { stoppedAt: rec.stoppedAt } : {}),
      ...(rec.endedAt ? { endedAt: rec.endedAt } : {}),
      ...(rec.interruptedAt ? { interruptedAt: rec.interruptedAt } : {}),
      ...(rec.restartFailed && isStoppedState(st)
        ? { restartFailed: { ...rec.restartFailed } }
        : {}),
      ...(rec.trustAsked && !isStoppedState(st) ? { trustWait: true } : {}),
      ...(rec.trustDeclined && isStoppedState(st)
        ? { trustDeclined: true }
        : {}),
      ...(stateDir &&
      isStoppedState(st) &&
      !rot?.ready &&
      getRuntime(rec.runtime)?.firstPrompt &&
      newestHandoff(agentFilesDir(stateDir, rec.id))
        ? { handoffOnFile: true }
        : {}),
      ...(rec.outcome ? { outcome: rec.outcome } : {}),
      ...(rec.usage ? { usage: rec.usage } : {}),
      ...(rot ? { rotation: rot } : {}),
      ...(rec.rotations?.length
        ? {
            rotations: rec.rotations.length,
            lastRotation: rec.rotations[rec.rotations.length - 1],
          }
        : {}),
      ...(s ? { session: contractInfo(s) } : {}),
    };
  };
  for (const s of sessions) {
    const rec = bySession.get(s.ref.id);
    if (!rec) continue;
    shown.add(rec.id);
    rows.push(row(rec, s));
  }
  for (const rec of records) if (!shown.has(rec.id)) rows.push(row(rec));
  return rows;
}

function recordFields(rec: AgentRecord): Partial<AgentRow> {
  return {
    ...(rec.displayName ? { displayName: rec.displayName } : {}),
    persona: rec.persona,
    runtime: rec.runtime,
    ...(rec.model ? { model: rec.model } : {}),
    ...(rec.subagents
      ? {
          subagentModel: rec.subagents.model ?? INHERIT,
          subagentModelFrom: rec.subagents.from,
        }
      : {}),
    ...(rec.version ? { version: rec.version } : {}),
    ...(rec.permission ? { permission: rec.permission } : {}),
    ...(rec.allow ? { allow: [...rec.allow] } : {}),
    ...(rec.overrides?.length ? { overrides: [...rec.overrides] } : {}),
    ...(rec.resumeOnRestart !== undefined
      ? { resumeOnRestart: rec.resumeOnRestart }
      : {}),
    ...(rec.signIn ? { signIn: rec.signIn.label } : {}),
    ...newerOf(rec),
    workspace: rec.workspace,
    cwd: rec.cwd,
    ...(rec.outside ? { outside: true } : {}),
  };
}

export function newerOf(
  rec: Pick<AgentRecord, "runtime" | "model" | "version">,
): {
  newer?: string;
} {
  if (!rec.version || rec.version === "latest" || !rec.model) return {};
  const m = getRuntime(rec.runtime)
    ?.models?.()
    .find((x) => x.id === rec.model);
  return m && m.latest !== rec.version ? { newer: m.latest } : {};
}

export function noteEnded(
  stateDir: string,
  sessions: SessionInfo[],
  records: AgentRecord[],
  sessionTmpBase = defaultSessionTmpBase(stateDir),
): void {
  const byId = new Map(sessions.map((s) => [s.ref.id, s]));
  for (const rec of records) {
    const s = byId.get(rec.session.id);
    if (s?.exited && rec.sessionTmp) {
      removeSessionTmp(rec.sessionTmp, sessionTmpBase);
      delete rec.sessionTmp;
      writeRecord(stateDir, rec);
    }
    if (!s?.exited || s.exitCode === undefined) continue;
    if (rec.endedAt || rec.stoppedAt || rec.restartFailed) continue;
    rec.endedAt = new Date().toISOString();
    rec.exitCode = s.exitCode;
    writeRecord(stateDir, rec);
  }
}

export function checkWorkspaceName(where: string, ws: unknown): string {
  const k = typeof ws === "string" ? resolveWorkspaceInput(ws) : ws;
  if (typeof k !== "string" || !WORKSPACE_NAME_RE.test(k))
    throw usage(`${where}: "${String(ws)}" is not a project`);
  return k;
}

export async function listAgents(
  d: AgentsResolved,
  ws: string,
  opts: { startHost?: boolean; stopped?: boolean } = {},
): Promise<AgentRow[]> {
  checkWorkspaceName("agents list", ws);
  agentsConfigValid(d);
  let all: SessionInfo[];
  if (opts.startHost === false) {
    const c = await d.connectExisting();
    try {
      all = c ? await c.list() : [];
    } finally {
      c?.close();
    }
  } else all = await withClient(d, (c) => c.list());
  const sessions = all.filter((s) => inWorkspace(s, d.dist, ws));
  const records = listRecords(d.stateDir()).filter((r) => r.workspace === ws);
  noteEnded(d.stateDir(), sessions, records, d.sessionTmpBase);
  const rows = agentRows(sessions, records, d.stateDir(), policyResolver(d));
  addHelperCounts(d, rows, records);
  addRestartResume(d, rows, records);
  await addMcpStale(d, rows);
  addPersonaNewer(d, rows, records, ws);
  const ordered = inAgentOrder(
    rows,
    (r) => ({ ws, id: r.agent, startedAt: r.startedAt }),
    (w) => agentOrderOf(w),
  );
  return opts.stopped
    ? ordered.filter((r) => isStoppedState(r.state))
    : ordered;
}

export async function orderAgent(
  d: AgentsResolved,
  ws: string,
  id: string,
  to: AgentMove,
): Promise<{ order: string[]; position: number; of: number }> {
  agentRecord(d, id, ws);
  const shown = (await listAgents(d, ws, { startHost: false })).map(
    (r) => r.agent,
  );
  let next: string[];
  try {
    next = moveInOrder(shown, id, to);
  } catch (err) {
    throw new AgentError((err as Error).message, { usage: true });
  }
  const order = setAgentOrder(ws, next);
  return { order, position: order.indexOf(id) + 1, of: order.length };
}

function addRestartResume(
  d: AgentsResolved,
  rows: AgentRow[],
  records: AgentRecord[],
): void {
  const of = restartResolver(d);
  const byId = new Map(records.map((r) => [r.id, r]));
  for (const row of rows) {
    const rec = byId.get(row.agent);
    if (rec) row.resumesOnRestart = of(rec);
  }
}

export function restartResolver(
  d: AgentsResolved,
): (rec: AgentRecord) => boolean {
  const find = personaLookup(d);
  return (rec) => resumesOnRestart(rec, find(rec));
}

export function personaLookup(
  d: AgentsResolved,
): (rec: AgentRecord) => Persona | undefined {
  const byWs = new Map<string, Map<string, Persona> | null>();
  return (rec) => {
    if (isServerScope(rec.workspace)) return serverPersona();
    if (!byWs.has(rec.workspace)) {
      try {
        byWs.set(rec.workspace, personas(d, agentsConfig(d), rec.workspace));
      } catch {
        byWs.set(rec.workspace, null);
      }
    }
    return byWs.get(rec.workspace)?.get(rec.persona);
  };
}

export function resumesOnRestart(rec: AgentRecord, p?: Persona): boolean {
  return rec.resumeOnRestart ?? Boolean(p && (p.standing || p.resumeOnRestart));
}


export interface McpStale {
  adds: string[];
  drops: string[];
  den?: DenToolsOld;
}

export function withDenTools(
  st: McpStale | undefined,
  den: DenToolsOld | undefined,
): McpStale | undefined {
  if (!den) return st;
  return { ...(st ?? { adds: [], drops: [] }), den };
}

export const HUB_NOW_TTL_MS = 30_000;
const hubNowCache = new WeakMap<
  AgentsResolved["hub"],
  { at: number; v: Promise<string | null> }
>();

export function hubNow(
  d: Pick<AgentsResolved, "hub" | "denBase">,
  fresh = false,
): Promise<string | null> {
  const had = hubNowCache.get(d.hub);
  if (!fresh && had && Date.now() - had.at < HUB_NOW_TTL_MS) return had.v;
  const v = d
    .hub()
    .then((h) => (h ? `${denHubProxy(d)}/mcp` : null))
    .catch(() => null);
  hubNowCache.set(d.hub, { at: Date.now(), v });
  return v;
}

export const defaultHubNow = (fresh = false): Promise<string | null> =>
  hubNow({ hub: defaultHub, denBase: defaultDenBase }, fresh);

const LOOPBACK_HOST = /^(localhost|127(\.\d{1,3}){3}|::1)$/;

export function sameMcpUrl(had: unknown, now: string): boolean {
  if (had === now) return true;
  if (typeof had !== "string") return false;
  let a: URL, b: URL;
  try {
    a = new URL(had);
    b = new URL(now);
  } catch {
    return false;
  }
  const host = (u: URL) => u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const loop = (u: URL) => LOOPBACK_HOST.test(host(u));
  const trail = (p: string) => p.replace(/\/+$/, "") || "/";
  return (
    (host(a) === host(b) || (loop(a) && loop(b))) &&
    a.protocol === b.protocol &&
    a.port === b.port &&
    trail(a.pathname) === trail(b.pathname) &&
    a.search === b.search
  );
}

export function mcpStaleOf(
  filesDir: string,
  hubUrl: string | null,
  o: { waiting?: boolean } = {},
): McpStale | undefined {
  let servers: Record<string, { url?: unknown }>;
  try {
    servers =
      (
        JSON.parse(
          fs.readFileSync(path.join(filesDir, "mcp.json"), "utf-8"),
        ) as { mcpServers?: Record<string, { url?: unknown }> }
      ).mcpServers ?? {};
  } catch {
    return undefined;
  }
  const had = servers[HUB_SERVER];
  const adds: string[] = [];
  const drops: string[] = [];
  if (hubUrl && (!had || !sameMcpUrl(had.url, hubUrl))) adds.push(HUB_SERVER);
  if (!hubUrl && had && !o.waiting) drops.push(HUB_SERVER);
  return adds.length || drops.length ? { adds, drops } : undefined;
}

async function addMcpStale(d: AgentsResolved, rows: AgentRow[]): Promise<void> {
  const running = rows.filter((r) => r.state === "running");
  if (!running.length) return;
  const url = await hubNow(d);
  const waiting = d.hubProblem() !== null;
  for (const r of running) {
    const st = withDenTools(
      mcpStaleOf(agentFilesDir(d.stateDir(), r.agent), url, { waiting }),
      (() => {
        const rec = readRecord(d.stateDir(), r.agent);
        return rec ? denToolsOld(rec, r.startedAt, d.stateDir()) : undefined;
      })(),
    );
    if (st) r.mcpStale = st;
    const rec = r.startedAt ? { id: r.agent, startedAt: r.startedAt } : null;
    const failed = rec ? mcpLoadFailures(d.stateDir(), rec) : [];
    if (failed.length) r.mcpFailed = failed;
  }
}

export async function staleAgents(
  d: AgentsResolved,
  opts: { fresh?: boolean } = {},
): Promise<{ id: string; workspace: string; stale: McpStale }[]> {
  const url = await hubNow(d, opts.fresh);
  let live: SessionInfo[] = [];
  const c = await d.connectExisting();
  try {
    live = c ? (await c.list()).filter((s) => !s.exited) : [];
  } finally {
    c?.close();
  }
  const out: { id: string; workspace: string; stale: McpStale }[] = [];
  for (const rec of listRecords(d.stateDir())) {
    const s = sessionOf(live, rec);
    if (!s) continue;
    const st = withDenTools(
      mcpStaleOf(agentFilesDir(d.stateDir(), rec.id), url, {
        waiting: d.hubProblem() !== null,
      }),
      denToolsOld(rec, s.startedAt ?? rec.startedAt, d.stateDir()),
    );
    if (st) out.push({ id: rec.id, workspace: rec.workspace, stale: st });
  }
  return out;
}

export interface AgentTools {
  agent: string;
  workspace: string;
  hub: {
    connected: boolean;
    loaded: boolean;
    restart: boolean;
  };
  note: string;
  webUrl: string | null;
  links?: AgentLinks;
  address: string;
}

export async function agentTools(
  d: AgentsResolved,
  id: string,
  ws: string,
): Promise<AgentTools> {
  const rec = agentRecord(d, id, ws);
  const url = await hubNow(d);
  const files = agentFilesDir(d.stateDir(), rec.id);
  const problem = url === null ? d.hubProblem() : null;
  const st = mcpStaleOf(files, url, { waiting: problem !== null });
  const connected = url !== null;
  let loaded = connected
    ? !st?.adds.includes(HUB_SERVER)
    : Boolean(mcpStaleOf(files, url)?.drops.includes(HUB_SERVER));
  let restart = Boolean(st);
  const failed =
    loaded || connected
      ? (mcpLoadFailures(d.stateDir(), rec).find((f) => f.server === HUB_SERVER)
          ?.error ?? null)
      : null;
  if (failed) {
    loaded = false;
    restart = true;
  }
  const note = problem
    ? `${problem}. Nothing for the person to do: Hub isn't disconnected. Once Den reads the token again, it restarts you to load Hub's tools if you need them (this conversation stays).`
    : failed
      ? `${connected ? "Hub is connected, but" : "Hub was disconnected, and"} you couldn't load its tools when you started (${failed}). Den restarts you to load them once Hub answers (this conversation stays); a person can also restart you from Den now. No token step is needed.`
      : !connected
        ? loaded
          ? "Hub was disconnected; its tools go when the person restarts you from Den."
          : "This Den is not connected to Hub. A person connects it in Settings › Hub."
        : restart
          ? "Hub is connected, but you started without its tools. Ask the person to restart you from Den (Restart keeps this conversation); no token step is needed."
          : "Hub is connected and its tools (hub_*) are yours.";
  const webUrl = safeWebUrl(d);
  const links = agentLinks(webUrl, rec.workspace, rec.id);
  return {
    agent: rec.id,
    workspace: rec.workspace,
    hub: { connected, loaded, restart },
    note,
    webUrl,
    ...(links ? { links } : {}),
    address: webUrl ? addressBriefLine(webUrl) : addressNotSetNote(),
  };
}

function safeWebUrl(d: AgentsResolved): string | null {
  try {
    return peopleAddress(d.webUrl());
  } catch {
    return null;
  }
}

function agentsConfigValid(d: AgentsResolved): void {
  d.agentsConfig();
}

function helperSettings(d: AgentsResolved): HelperSettings {
  try {
    return d.agentsConfig().helpers ?? HELPER_DEFAULTS;
  } catch {
    return HELPER_DEFAULTS;
  }
}

function addHelperCounts(
  d: AgentsResolved,
  rows: AgentRow[],
  records: AgentRecord[],
): void {
  const settings = helperSettings(d);
  const byId = new Map(records.map((r) => [r.id, r]));
  for (const row of rows) {
    const rec = byId.get(row.agent);
    if (!rec) continue;
    const h = rowHelpers(
      rec,
      !isStoppedState(row.state),
      settings,
      d.env,
      Date.now(),
      readClearedAt(agentFilesDir(d.stateDir(), rec.id)),
      row.startedAt,
    );
    if (h) row.helpers = h;
  }
}

export const ROW_HELPERS_SENT = 10;

export function rowHelpers(
  rec: AgentRecord,
  live: boolean,
  settings: HelperSettings = HELPER_DEFAULTS,
  env: NodeJS.ProcessEnv = process.env,
  now = Date.now(),
  clearedAt?: number,
  liveSince?: string,
): AgentRow["helpers"] {
  const rt = getRuntime(rec.runtime);
  if (!rt?.helpers) return undefined;
  let all: Helper[] = [];
  try {
    all = rt.helpers(rec, {
      env,
      now,
      settings,
      agentLive: live,
      ...(live && liveSince ? { liveSince: Date.parse(liveSince) } : {}),
    });
  } catch {
    return undefined;
  }
  const { shown: hs, cleared } = splitCleared(all, clearedAt);
  if (!hs.length) return undefined;
  const active = hs.filter((h) => !isEnded(h));
  return {
    running: hs.filter((h) => h.status === "running").length,
    idle: hs.filter((h) => h.status === "idle").length,
    ended: hs.filter((h) => isEnded(h)).length,
    total: hs.length,
    cleared: cleared.length,
    activeCount: active.length,
    active: active
      .filter((h) => h.status === "running")
      .sort((a, b) => (a.startedAt ?? 0) - (b.startedAt ?? 0))
      .slice(0, ROW_HELPERS_SENT),
  };
}

export async function agentHelpers(
  d: AgentsResolved,
  id: string,
  ws?: string,
): Promise<{
  rec: AgentRecord;
  supported: boolean;
  live: boolean;
  helpers: Helper[];
  cleared: Helper[];
  clearedAt?: number;
  note: string;
}> {
  agentsConfigValid(d);
  const rec = agentRecord(d, id, ws);
  const rt = getRuntime(rec.runtime);
  const state = await agentLive(d, rec);
  const live = state.agentLive;
  const all =
    rt?.helpers?.(rec, {
      env: d.env,
      settings: helperSettings(d),
      ...state,
    }) ?? [];
  const clearedAt = readClearedAt(agentFilesDir(d.stateDir(), rec.id));
  const { shown, cleared } = splitCleared(all, clearedAt);
  return {
    rec,
    supported: !!rt?.helpers,
    live,
    helpers: shown,
    cleared,
    ...(clearedAt !== undefined ? { clearedAt } : {}),
    note: HELPERS_READ_ONLY_NOTE,
  };
}

export async function runningSubagents(
  d: AgentsResolved,
): Promise<{ agent: string; startedAt?: number }[]> {
  const out: { agent: string; startedAt?: number }[] = [];
  for (const rec of listRecords(d.stateDir())) {
    const rt = getRuntime(rec.runtime);
    if (!rt?.helpers) continue;
    const state = await agentLive(d, rec);
    if (!state.agentLive) continue;
    for (const h of rt.helpers(rec, {
      env: d.env,
      settings: helperSettings(d),
      ...state,
    }))
      if (h.status === "running" && !h.earlier)
        out.push({ agent: rec.id, startedAt: h.startedAt });
  }
  return out;
}

const LAST_LINE_MAX = 300;

export interface AgentDetails {
  agent: string;
  workspace: string;
  lastPrompt: { text: string; at?: string } | null;
  exitCode?: number;
  lastLine?: string;
}

export async function agentDetails(
  d: AgentsResolved,
  id: string,
  ws?: string,
): Promise<AgentDetails> {
  const rec = agentRecord(d, id, ws);
  const rt = getRuntime(rec.runtime);
  let readMaxBytes: number | undefined;
  try {
    readMaxBytes = d.agentsConfig().turnReadMaxBytes;
  } catch {
    /* empty */
  }
  const prompt = rec.resumeToken
    ? (rt?.lastPrompt?.(rec.resumeToken, d.env, { readMaxBytes }) ?? null)
    : null;
  const out: AgentDetails = {
    agent: rec.id,
    workspace: rec.workspace,
    lastPrompt: prompt,
  };
  let c: HostClient | null = null;
  try {
    c = await d.connectExisting();
    const s = c ? sessionOf(await c.list(), rec) : undefined;
    if (c && s?.exited) {
      if (s.exitCode !== undefined) out.exitCode = s.exitCode;
      const lines = plainLines(
        (await c.scrollback(s.ref.id, 64 * 1024)).toString("utf-8"),
      ).filter((l) => l.trim());
      const last = lines[lines.length - 1];
      if (last)
        out.lastLine = [...redactSecrets(last.trim())]
          .slice(0, LAST_LINE_MAX)
          .join("");
    }
  } catch {
    /* empty */
  } finally {
    c?.close();
  }
  return out;
}

export function clearAgentHelpers(
  d: AgentsResolved,
  id: string,
  ws?: string,
  now = Date.now(),
): { rec: AgentRecord; clearedAt: number } {
  const rec = agentRecord(d, id, ws);
  writeClearedAt(agentFilesDir(d.stateDir(), rec.id), now);
  return { rec, clearedAt: now };
}

export async function agentHelperTranscript(
  d: AgentsResolved,
  id: string,
  helperId: string,
  ws?: string,
  limit?: number,
): Promise<HelperTranscript & { note: string }> {
  agentsConfigValid(d);
  const rec = agentRecord(d, id, ws);
  const rt = getRuntime(rec.runtime);
  const t = rt?.helperTranscript?.(rec, helperId, {
    env: d.env,
    settings: helperSettings(d),
    ...(await agentLive(d, rec)),
    ...(limit ? { limit } : {}),
  });
  if (!t) throw refused(`agent ${id} has no helper "${helperId}"`, [], 404);
  return { ...t, note: HELPERS_READ_ONLY_NOTE };
}

async function agentLive(
  d: AgentsResolved,
  rec: AgentRecord,
): Promise<{ agentLive: boolean; liveSince?: number }> {
  try {
    const c = await d.connectExisting();
    if (!c) return { agentLive: false };
    try {
      const s = sessionOf(await c.list(), rec);
      if (!s || s.exited) return { agentLive: false };
      const since = Date.parse(s.startedAt);
      return Number.isFinite(since)
        ? { agentLive: true, liveSince: since }
        : { agentLive: true };
    } finally {
      c.close();
    }
  } catch {
    return { agentLive: false };
  }
}


function agentsConfig(d: AgentsResolved): ResolvedAgentsConfig {
  try {
    return d.agentsConfig();
  } catch (e) {
    throw refused((e as Error).message, [], 422);
  }
}

export function projectPersonaDirs(
  d: AgentsResolved,
  ws: string | undefined,
): string[] {
  if (!ws || isServerScope(ws)) return [];
  try {
    if (!d.workspaceExists(ws)) return [];
  } catch {
    return [];
  }
  return [...workspaceRepoFolders(d, ws).values()].map((dir) =>
    path.join(dir, ".den", "personas"),
  );
}

function addPersonaNewer(
  d: AgentsResolved,
  rows: AgentRow[],
  records: AgentRecord[],
  ws: string,
): void {
  let all: Map<string, Persona>;
  try {
    all = personas(d, d.agentsConfig(), ws);
  } catch {
    return;
  }
  const byId = new Map(records.map((r) => [r.id, r]));
  for (const row of rows) {
    const rec = byId.get(row.agent);
    const p = rec?.personaHash ? all.get(rec.persona) : undefined;
    const now = p ? personaHashOf(p) : undefined;
    if (!p || !now || now === rec!.personaHash) continue;
    row.personaNewer = {
      version: p.personaVersion ?? now.slice(0, 7),
      hash: now,
    };
  }
}

export function personaHashOf(p: Persona): string | undefined {
  try {
    return createHash("sha256").update(fs.readFileSync(p.source)).digest("hex");
  } catch {
    return undefined;
  }
}

function personas(
  d: AgentsResolved,
  cfg: ResolvedAgentsConfig,
  ws?: string,
): Map<string, Persona> {
  try {
    const all = loadPersonas(
      resolvePackDirs(cfg.personaPacks, d.distRoot()),
      undefined,
      { defaultPack: cfg.defaultPackGuardrails, packs: cfg.packGuardrails },
      localPersonasDir(d.stateDir()),
      projectPersonaDirs(d, ws),
    );
    if (isServerScope(ws)) all.set(SERVER_PERSONA_ID, serverPersona());
    return all;
  } catch (e) {
    throw refused((e as Error).message, [], 422);
  }
}

function serviceAt(
  d: AgentsResolved,
  ws: string,
  cwd: string | undefined,
): string | undefined {
  if (!cwd) return undefined;
  try {
    let best: { address: string; path: string } | undefined;
    for (const svc of d.workspaceServices(ws)) {
      const rel = path.relative(svc.path, cwd);
      if (rel.startsWith("..") || path.isAbsolute(rel)) continue;
      if (!best || svc.path.length > best.path.length) best = svc;
    }
    return best?.address;
  } catch {
    return undefined;
  }
}

export function policyResolver(
  d: AgentsResolved,
): (rec: AgentRecord) => RotationPolicy | undefined {
  let cfg: ResolvedAgentsConfig | null | undefined;
  const byWs = new Map<string, Map<string, Persona> | null>();
  return (rec) => {
    if (cfg === undefined) {
      try {
        cfg = d.agentsConfig();
      } catch {
        cfg = null;
      }
    }
    if (!cfg) return undefined;
    const key = rec.workspace;
    if (!byWs.has(key)) {
      try {
        byWs.set(key, personas(d, cfg, rec.workspace));
      } catch {
        byWs.set(key, null);
      }
    }
    const all = byWs.get(key);
    if (!all) return undefined;
    return effectiveRotation(d, cfg, rec, all.get(rec.persona));
  };
}

export function rotationOf(
  d: AgentsResolved,
  rec: AgentRecord,
): RotationInfo | null {
  return rotationInfo(d.stateDir(), rec, policyResolver(d)(rec));
}

export function effectiveRotation(
  d: AgentsResolved,
  cfg: ResolvedAgentsConfig,
  who: { id: string; persona: string; workspace: string; cwd?: string },
  persona: Persona | undefined,
): RotationPolicy {
  const r = resolveRotate(
    {
      agent: who.id,
      persona: who.persona,
      workspace: who.workspace,
      ...(serviceAt(d, who.workspace, who.cwd)
        ? { service: serviceAt(d, who.workspace, who.cwd) }
        : {}),
      ...(persona?.standing ? { standing: true } : {}),
    },
    readRotateFile(d.stateDir()),
    cfg.rotateOrg ??
      (cfg.rotate
        ? {
            after_compactions: cfg.rotate.afterCompactions || "never",
            ...(cfg.rotate.standing === false ? { standing: false } : {}),
          }
        : undefined),
  );
  return {
    afterCompactions:
      persona && !persona.guardrails?.hooks ? 0 : r.afterCompactions,
    onDue: r.onDue,
    onPrMerged: r.onPrMerged,
    from: {
      after_compactions: sourceText(r.source.after_compactions),
      on_due: sourceText(r.source.on_due),
      on_pr_merged: sourceText(r.source.on_pr_merged),
    },
  };
}

export type ListedPersona = Omit<Persona, "prompt" | "guardrailsSet"> & {
  permission?: PermissionIntent;
};

function listed(p: Persona): ListedPersona {
  const { prompt: _p, guardrailsSet: _g, ...rest } = p;
  const permission = intentOf(p.permissionMode);
  return { ...rest, ...(permission ? { permission } : {}) };
}

export function listPersonas(d: AgentsResolved, ws?: string): ListedPersona[] {
  return [
    ...personas(
      d,
      agentsConfig(d),
      isServerScope(ws) ? undefined : ws,
    ).values(),
  ]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(listed);
}

export interface SubagentsReport {
  model: string;
  from: "org" | "default";
  claudeAiConnectors: boolean;
  personas: Array<{ id: string; model: string }>;
  agents: Array<{ id: string; model: string; from: SubagentModelFrom }>;
  personasError?: string;
}

export function subagentsReport(d: AgentsResolved): SubagentsReport {
  const s = agentsConfig(d).subagents ?? SUBAGENT_DEFAULTS;
  let personas: SubagentsReport["personas"] = [];
  let personasError: string | undefined;
  try {
    personas = listPersonas(d).flatMap((p) =>
      p.subagentModel ? [{ id: p.id, model: p.subagentModel }] : [],
    );
  } catch (e) {
    personasError = (e as Error).message;
  }
  const agents = listRecords(d.stateDir())
    .flatMap((r) =>
      r.subagents
        ? [
            {
              id: r.id,
              model: r.subagents.model ?? INHERIT,
              from: r.subagents.from,
            },
          ]
        : [],
    )
    .sort((a, b) => a.id.localeCompare(b.id));
  return {
    model: s.model,
    from: orgModelFrom(s),
    claudeAiConnectors: s.claudeAiConnectors,
    personas,
    agents,
    ...(personasError ? { personasError } : {}),
  };
}

export function personaDetail(
  d: AgentsResolved,
  id: string,
  ws?: string,
): ListedPersona & { instructions: string } {
  const p = personas(
    d,
    agentsConfig(d),
    isServerScope(ws) ? undefined : ws,
  ).get(id);
  if (!p) throw refused(`no persona "${id}"`, [], 404);
  return { ...listed(p), instructions: p.prompt };
}

export function registries(d: AgentsResolved): {
  roles: RoleTemplate[];
  categories: Category[];
} {
  const cfg = agentsConfig(d);
  return {
    roles: roleRegistry(cfg.roles),
    categories: categoryRegistry(cfg.categories),
  };
}

function personaChoices(d: AgentsResolved) {
  syncCatalog(d);
  const reg = registries(d);
  return {
    roles: reg.roles.map((r) => r.id),
    categories: reg.categories.map((c) => c.id),
    runtimes: runtimeIds()
      .filter((id) => getRuntime(id)?.catalog || id === DEFAULT_RUNTIME_ID)
      .map((id) => ({ id, models: getRuntime(id)?.models?.() ?? [] })),
  };
}

function checkedInput(d: AgentsResolved, body: unknown): PersonaInput {
  try {
    return checkPersonaInput(body, personaChoices(d));
  } catch (e) {
    if (e instanceof PersonaInputError) throw usage(e.message);
    throw e;
  }
}

export function createPersona(d: AgentsResolved, body: unknown): ListedPersona {
  const input = checkedInput(d, body);
  const all = personas(d, agentsConfig(d));
  const id = newPersonaId(input, new Set(all.keys()));
  writeLocalPersona(d.stateDir(), id, input);
  return personaDetail(d, id);
}

export function updatePersona(
  d: AgentsResolved,
  id: string,
  body: unknown,
): ListedPersona {
  const p = personas(d, agentsConfig(d)).get(id);
  if (!p) throw refused(`no persona "${id}"`, [], 404);
  if (p.origin !== "local" || !localPersonaExists(d.stateDir(), id))
    throw new AgentError(
      `${id} is ${p.origin === "builtin" ? "built in" : `the ${p.origin}'s`}: duplicate it to edit a copy of your own`,
      { status: 409, code: "read_only" },
    );
  writeLocalPersona(d.stateDir(), id, checkedInput(d, body));
  return personaDetail(d, id);
}

export type PersonaHeldCheck =
  | {
      ok: true;
      summary: string;
      params: Record<string, string>;
      details: string[];
      detailKeys: DetailKey[];
      args: Record<string, unknown>;
      personOnly?: true;
    }
  | { ok: false; error: string };

function personaPersonOnly(
  d: AgentsResolved,
  c: PersonaHeldCheck,
): PersonaHeldCheck {
  if (!c.ok) return c;
  let routine = false;
  try {
    routine = personalNoSandbox(d.agentsConfig());
  } catch {
    routine = false;
  }
  return routine ? c : { ...c, personOnly: true };
}

export interface PersonaAsker {
  agent?: string;
  project?: string;
}

function personaReview(input: PersonaInput): ReviewLine[] {
  const cmds = input.allowedCommands.join(", ");
  return [
    ...(input.displayName
      ? [
          rl(`Name: ${input.displayName}`, "ap.det.persona.name", {
            v: input.displayName,
          }),
        ]
      : []),
    rl(`Role: ${input.role}`, "ap.det.persona.role", { v: input.role }),
    rl(`Category: ${input.category}`, "ap.det.persona.category", {
      v: input.category,
    }),
    rl(`Description: ${input.description}`, "ap.det.persona.description", {
      v: input.description,
    }),
    input.model
      ? rl(
          `Runtime: ${input.runtime}, model ${input.model} (${input.version})`,
          "ap.det.persona.runtimeModel",
          {
            v: input.runtime,
            model: input.model,
            version: String(input.version ?? ""),
          },
        )
      : rl(`Runtime: ${input.runtime}`, "ap.det.persona.runtime", {
          v: input.runtime,
        }),
    rl(`Mode: ${input.permission}`, "ap.det.persona.mode", {
      v: input.permission,
    }),
    cmds
      ? rl(`Allowed commands: ${cmds}`, "ap.det.persona.commands", { v: cmds })
      : rl("Allowed commands: none", "ap.det.persona.commandsNone"),
    rl("Instructions:", "ap.det.persona.instructions"),
    rl(input.instructions, "ap.det.asWritten", { v: input.instructions }),
  ];
}

const heldError = (e: unknown): { ok: false; error: string } => ({
  ok: false,
  error: (e as Error).message,
});

const LOCAL_FILE_LINE: ReviewLine = rl(
  "File: this machine's own personas (not shared with the project)",
  "ap.det.persona.local",
);

const projectOfAsker = (who: PersonaAsker): string | undefined =>
  who.project && !isServerScope(who.project) ? who.project : undefined;

function personaHome(
  d: AgentsResolved,
  raw: Record<string, unknown>,
  who: PersonaAsker,
  verb: "add" | "change",
):
  | { ok: true; ws?: string; repo?: string; dir?: string }
  | { ok: false; error: string } {
  const mine = projectOfAsker(who);
  const asked =
    typeof raw.project === "string" && raw.project.trim()
      ? raw.project.trim()
      : undefined;
  if (mine && asked && asked !== mine)
    return {
      ok: false,
      error: `${who.agent ?? "this agent"} works in project ${mine}: it can ${verb} personas there only, not to project ${asked}`,
    };
  const ws = mine ?? asked;
  if (!ws) return { ok: true };
  checkWorkspaceName("persona", ws);
  if (!d.workspaceExists(ws)) return { ok: false, error: `no project "${ws}"` };
  const repos = workspaceRepoFolders(d, ws);
  const want =
    typeof raw.repo === "string" && raw.repo.trim()
      ? raw.repo.trim()
      : undefined;
  const repo = want ?? [...repos.keys()][0];
  if (!repo)
    return {
      ok: false,
      error: `project ${ws} has no repo to keep personas in: add one first`,
    };
  const folder = repos.get(repo);
  if (!folder)
    return {
      ok: false,
      error: `project ${ws} has no repo "${repo}" (its repos: ${[...repos.keys()].sort().join(", ")})`,
    };
  return { ok: true, ws, repo, dir: path.join(folder, ".den", "personas") };
}

function personaFields(raw: unknown): Record<string, unknown> {
  const {
    project: _p,
    repo: _r,
    ...rest
  } = (raw ?? {}) as Record<string, unknown>;
  return rest;
}

export function checkPersonaCreate(
  d: AgentsResolved,
  raw: unknown,
  who: PersonaAsker = {},
): PersonaHeldCheck {
  return personaPersonOnly(d, personaCreateCheck(d, raw, who));
}

function personaCreateCheck(
  d: AgentsResolved,
  raw: unknown,
  who: PersonaAsker,
): PersonaHeldCheck {
  try {
    const r = (raw ?? {}) as Record<string, unknown>;
    const home = personaHome(d, r, who, "add");
    if (!home.ok) return home;
    const input = checkedInput(d, personaFields(r));
    const id = newPersonaId(
      input,
      new Set(personas(d, agentsConfig(d), home.ws).keys()),
    );
    const name = input.displayName ?? id;
    if (!home.ws)
      return {
        ok: true,
        summary: `add persona ${name} (${id})`,
        params: { name, id },
        details: [LOCAL_FILE_LINE, ...personaReview(input)].map((l) => l[0]),
        detailKeys: [LOCAL_FILE_LINE, ...personaReview(input)].map((l) => l[1]),
        args: { ...input },
      };
    const where = `${home.ws} › ${home.repo}`;
    const file = projectPersonaFile(home.dir!, id);
    return {
      ok: true,
      summary: `add persona ${name} (${id}) to project ${where}`,
      params: { name, id, where, inProject: "1" },
      ...review([
        rl(
          `File: ${file} (new; commit it so the project's other Dens get it)`,
          "ap.det.persona.newFile",
          { file },
        ),
        ...personaReview(input),
      ]),
      args: { ...input, project: home.ws, repo: home.repo! },
    };
  } catch (e) {
    return heldError(e);
  }
}

export async function runPersonaCreate(
  d: AgentsResolved,
  args: Record<string, unknown>,
): Promise<ListedPersona> {
  if (typeof args.project !== "string") return createPersona(d, args);
  const home = personaHome(d, args, {}, "add");
  if (!home.ok || !home.dir) throw usage(home.ok ? "no project" : home.error);
  const input = checkedInput(d, personaFields(args));
  const id = newPersonaId(
    input,
    new Set(personas(d, agentsConfig(d), home.ws).keys()),
  );
  writeProjectPersona(home.dir, id, input);
  return personaDetail(d, id, home.ws);
}

function personaInputOf(p: Persona): Record<string, unknown> {
  return {
    ...(p.displayName ? { displayName: p.displayName } : {}),
    role: p.role,
    category: p.category,
    description: p.description,
    instructions: p.prompt,
    runtime: p.runtime ?? DEFAULT_RUNTIME_ID,
    ...(p.model ? { model: p.model } : {}),
    version: p.version ?? "latest",
    permission: intentOf(p.permissionMode) ?? "ask",
    allowedCommands: [...p.allowedCommands],
    ...(p.subagentModel ? { subagentModel: p.subagentModel } : {}),
    ...(p.skillPacks === "off" ? { skillPacks: "off" } : {}),
  };
}

export function checkPersonaUpdate(
  d: AgentsResolved,
  raw: Record<string, unknown>,
  who: PersonaAsker = {},
): PersonaHeldCheck {
  return personaPersonOnly(d, personaUpdateCheck(d, raw, who));
}

function personaUpdateCheck(
  d: AgentsResolved,
  raw: Record<string, unknown>,
  who: PersonaAsker,
): PersonaHeldCheck {
  try {
    const id = typeof raw.id === "string" ? raw.id.trim() : "";
    if (!id) return { ok: false, error: "id is required (a persona's id)" };
    const mine = projectOfAsker(who);
    const asked =
      typeof raw.project === "string" && raw.project.trim()
        ? raw.project.trim()
        : undefined;
    if (mine && asked && asked !== mine)
      return {
        ok: false,
        error: `${who.agent ?? "this agent"} works in project ${mine}: it can change personas there only, not in project ${asked}`,
      };
    const ws = mine ?? asked;
    if (ws && !d.workspaceExists(ws))
      return { ok: false, error: `no project "${ws}"` };
    const p = personas(d, agentsConfig(d), ws).get(id);
    if (!p) return { ok: false, error: `no persona "${id}"` };
    if (mine && p.origin !== "project")
      return {
        ok: false,
        error: `${id} is ${p.origin === "local" ? "this machine's own persona" : p.origin === "builtin" ? "built in" : `the ${p.origin}'s`}: a project's agent changes only its project's personas (its repos' .den/personas)`,
      };
    if (p.origin === "local" && !localPersonaExists(d.stateDir(), id))
      return { ok: false, error: `no persona "${id}"` };
    if (p.origin !== "local" && p.origin !== "project")
      return {
        ok: false,
        error: `${id} is ${p.origin === "builtin" ? "built in" : `the ${p.origin}'s`}: duplicate it (persona_create) to change a copy of your own`,
      };
    const was = personaInputOf(p);
    const given = Object.fromEntries(
      Object.entries(personaFields(raw)).filter(
        ([k, v]) => k !== "id" && v !== undefined,
      ),
    );
    for (const k of Object.keys(given))
      if (!(PERSONA_KEYS as readonly string[]).includes(k))
        return {
          ok: false,
          error: `${k}: unknown field (a persona takes ${PERSONA_KEYS.join(", ")})`,
        };
    const input = checkedInput(d, { ...was, ...given });
    const changed = PERSONA_KEYS.filter(
      (k) =>
        JSON.stringify((input as unknown as Record<string, unknown>)[k]) !==
        JSON.stringify(was[k]),
    );
    if (!changed.length)
      return { ok: false, error: `nothing to change in persona ${id}` };
    const fields = changed.join(", ");
    const inProject = p.origin === "project" && ws;
    const repo = inProject
      ? [...workspaceRepoFolders(d, ws).entries()].find(
          ([, dir]) =>
            path.resolve(path.join(dir, ".den", "personas", `${id}.md`)) ===
            path.resolve(p.source),
        )?.[0]
      : undefined;
    const where = inProject ? `${ws} › ${repo ?? "?"}` : undefined;
    return {
      ok: true,
      summary: `change persona ${id}: ${fields}${where ? ` in project ${where}` : ""}`,
      params: { id, fields, ...(where ? { where, inProject: "1" } : {}) },
      ...review([
        inProject
          ? rl(
              `File: ${p.source} (changed; commit it so the project's other Dens get it)`,
              "ap.det.persona.changedFile",
              { file: String(p.source) },
            )
          : LOCAL_FILE_LINE,
        ...changed.map((k): ReviewLine => {
          const v = (input as unknown as Record<string, unknown>)[k];
          const said = Array.isArray(v) ? v.join(", ") : String(v ?? "");
          return said || !Array.isArray(v)
            ? rl(`${k}: ${said}`, "ap.det.persona.field", { field: k, v: said })
            : rl(`${k}: none`, "ap.det.persona.fieldNone", { field: k });
        }),
        rl("As it will read:", "ap.det.persona.asItWillRead"),
        ...personaReview(input),
      ]),
      args: { id, ...input, ...(inProject ? { project: ws } : {}) },
    };
  } catch (e) {
    return heldError(e);
  }
}

export async function runPersonaUpdate(
  d: AgentsResolved,
  args: Record<string, unknown>,
): Promise<ListedPersona> {
  const { id, project, repo: _r, ...input } = args;
  if (typeof project !== "string") return updatePersona(d, String(id), input);
  const p = personas(d, agentsConfig(d), project).get(String(id));
  if (!p || p.origin !== "project")
    throw refused(`no persona "${String(id)}" in project ${project}`, [], 404);
  writeProjectPersona(
    path.dirname(p.source),
    String(id),
    checkedInput(d, input),
  );
  return personaDetail(d, String(id), project);
}

export function deletePersona(d: AgentsResolved, id: string): void {
  const p = personas(d, agentsConfig(d)).get(id);
  if (!p) throw refused(`no persona "${id}"`, [], 404);
  if (p.origin !== "local" || !deleteLocalPersona(d.stateDir(), id))
    throw new AgentError(
      `${id} isn't yours to delete: only local personas are`,
      {
        status: 409,
        code: "read_only",
      },
    );
}

export interface RuntimeChoice {
  id: string;
  label?: string;
  vendor?: string;
  denTools?: boolean;
  available: boolean;
  why?: string;
  version?: string;
  path?: string;
  source?: BinSource;
  searched?: string[];
  quarantined?: true;
  others?: RuntimeCopy[];
  setting?: string;
  workspaceSetting?: string;
  resume: boolean;
  default: boolean;
  models: RuntimeModel[];
  permissions?: RuntimePermissions;
  softNewline?: string;
}

export function runtimeSetting(
  d: AgentsResolved,
  id: string,
  ws?: string,
): BinSetting | null {
  if (ws) {
    const v = d.workspaceRuntimeBin(ws, id);
    if (v !== undefined && v !== null)
      return { value: v, source: "workspace", key: workspaceBinKey(ws, id) };
  }
  const g = d.runtimeBin(id);
  return g === undefined || g === null ? null : { value: g, source: "setting" };
}

export function detectRuntime(
  d: AgentsResolved,
  rt: Runtime,
  ws?: string,
): RuntimeDetect {
  return rt.detect(d.env, { bin: runtimeSetting(d, rt.id, ws) });
}

export function syncCatalog(d: AgentsResolved): void {
  const cfg = agentsConfig(d);
  let extra: CatalogEntry[];
  try {
    extra = [
      ...cfg.runtimeCatalog,
      ...d.userCatalog([
        ...BUILTIN_CATALOG.map((e) => e.id),
        ...cfg.runtimeCatalog.map((e) => e.id),
      ]),
    ];
  } catch (e) {
    throw refused((e as Error).message, [], 422);
  }
  syncConfiguredRuntimes(extra);
}

async function interactiveSearch(
  d: AgentsResolved,
  rts: Runtime[],
  ws?: string,
): Promise<void> {
  if (interactivePathAsked()) return;
  const searched = rts.some(
    (rt) => rt.catalog && !runtimeSetting(d, rt.id, ws),
  );
  if (searched)
    await ensureInteractivePath({
      env: d.env,
      timeoutMs: d.shellPathTimeoutSeconds() * 1000,
    });
}

function rank(r: RuntimeChoice): number {
  if (r.denTools === undefined) return 2;
  return r.available ? 0 : 1;
}

export async function listRuntimes(
  d: AgentsResolved,
  ws?: string,
): Promise<RuntimeChoice[]> {
  syncCatalog(d);
  const ids = runtimeIds();
  await interactiveSearch(
    d,
    ids.map((id) => getRuntime(id)!),
    ws,
  );
  const rows = await Promise.all(
    ids.map(async (id) => {
      const rt = getRuntime(id)!;
      const det = detectRuntime(d, rt, ws);
      const asked =
        det.available && det.path && rt.find?.versionArgs && !det.quarantined
          ? await runtimeVersion(det.path, rt.find.versionArgs, d.env)
          : undefined;
      const version =
        asked ??
        det.version ??
        (det.quarantined && det.path ? installVersion(det.path) : undefined);
      return {
        id,
        ...(rt.label ? { label: rt.label } : {}),
        ...(rt.vendor ? { vendor: rt.vendor } : {}),
        ...(rt.catalog ? { denTools: rt.denTools === true } : {}),
        available: det.available,
        ...(det.available ? {} : { why: det.why ?? "unavailable" }),
        ...(version ? { version } : {}),
        ...(det.path ? { path: det.path } : {}),
        ...(det.source ? { source: det.source } : {}),
        ...(det.quarantined ? { quarantined: true as const } : {}),
        ...(det.others?.length ? { others: det.others } : {}),
        ...(rt.find
          ? {
              searched: det.searched ?? [],
              setting: binSettingKey(id),
              ...(ws ? { workspaceSetting: workspaceBinKey(ws, id) } : {}),
            }
          : {}),
        resume: Boolean(rt.resume),
        default: id === DEFAULT_RUNTIME_ID,
        models: rt.models?.() ?? [],
        ...(rt.permissions ? { permissions: rt.permissions } : {}),
      };
    }),
  );
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i)
    .map((x) => x.r);
}

export async function setRuntimePath(
  d: AgentsResolved,
  req: {
    id: string;
    scope: "global" | "workspace";
    workspace?: string;
    bin: string | null;
  },
): Promise<RuntimeChoice> {
  syncCatalog(d);
  const rt = runtimeFor(req.id);
  if (!rt.catalog)
    throw usage(`${req.id} has no CLI to find: its path can't be set`);
  let ws: string | undefined;
  if (req.scope === "workspace") {
    ws = checkWorkspaceName("runtime path", req.workspace);
    if (!d.workspaceExists(ws))
      throw usage(`project "${ws}" does not exist`, 404);
  }
  if (req.bin !== null) {
    const c = await checkRuntimeBin(rt.catalog, req.bin, d.env);
    if (!c.ok) throw refused(c.why, [], 422);
    d.saveRuntimeBin(req.scope, ws, rt.id, c.path);
  } else d.saveRuntimeBin(req.scope, ws, rt.id, null);
  const rows = await listRuntimes(d, ws);
  return rows.find((r) => r.id === rt.id)!;
}

async function availableOrRefuse(
  d: AgentsResolved,
  rt: Runtime,
  ws?: string,
): Promise<RuntimeDetect> {
  await interactiveSearch(d, [rt], ws);
  const det = detectRuntime(d, rt, ws);
  if (!det.available)
    throw refused(
      `${rt.id} is unavailable: ${det.why ?? "unknown"}`,
      rt.find
        ? [
            `Install it, or set ${binSettingKey(rt.id)} to its absolute path in ${d.userConfigFile()}.`,
            `\`${d.cli} agents doctor\` shows where it looked.`,
          ]
        : [],
      503,
    );
  quarantineOrRefuse(d, rt, det);
  return det;
}

function quarantineOrRefuse(
  d: AgentsResolved,
  rt: Runtime,
  det: RuntimeDetect,
): void {
  if (!det.available || !det.quarantined || !det.path) return;
  const name = rt.label || rt.id;
  const key = binSettingKey(rt.id);
  const others = (det.others ?? []).filter((o) => !o.quarantined);
  const dir = path.dirname(det.path);
  throw new AgentError(
    `${rt.id} can't start: macOS has quarantined ${det.path} (com.apple.quarantine), so Den did not run it and macOS showed no warning. ` +
      (others.length
        ? `A person can use another copy found (${others.map((o) => o.path).join(", ")}) or clear this one.`
        : "A person can clear it, or install another copy."),
    {
      status: 409,
      code: RUNTIME_QUARANTINED,
      hints: [
        ...others.map(
          (o) =>
            `Use another copy: set ${key} to ${o.path} in ${d.userConfigFile()} (or Settings › Runtimes › Use this).`,
        ),
        `Or clear it yourself: in ${dir}, run ${path.basename(det.path)} once from a terminal and allow it when macOS asks. Den never removes the quarantine.`,
      ],
      quarantined: {
        runtime: rt.id,
        name,
        path: det.path,
        dir,
        scope: det.source === "workspace" ? "workspace" : "global",
        setting: key,
        others,
      },
    },
  );
}

async function notQuarantined(
  d: AgentsResolved,
  runtime: string,
  ws?: string,
): Promise<void> {
  syncCatalog(d);
  const rt = getRuntime(runtime);
  if (!rt) return;
  await interactiveSearch(d, [rt], ws);
  quarantineOrRefuse(d, rt, detectRuntime(d, rt, ws));
}

function runtimeFor(id: string): Runtime {
  const rt = getRuntime(id);
  if (!rt)
    throw usage(`no runtime "${id}" (runtimes: ${runtimeIds().join(", ")})`);
  return rt;
}

function sessionOf(
  sessions: SessionInfo[],
  rec: AgentRecord,
): SessionInfo | undefined {
  return sessions.find((s) => s.ref.id === rec.session.id);
}

function liveSessionOf(
  sessions: SessionInfo[],
  rec: AgentRecord,
): SessionInfo | undefined {
  const own = sessionOf(sessions, rec);
  if (own && !own.exited) return own;
  return sessions.find((s) => !s.exited && s.name === rec.sessionName) ?? own;
}

export function launchedFromHandoff(rec: AgentRecord): boolean {
  const token = rec.resumeToken;
  if (!token || !rec.launched || !rec.rotations?.length) return false;
  return rec.rotations.every((x) => x.conversation !== token);
}

async function namedId(
  d: AgentsResolved,
  name: string,
  ws: string,
): Promise<string | null> {
  const slug = nameSlug(name);
  const sessions = await withClient(d, (c) => c.list());
  const live = (rec: AgentRecord) => {
    const s = sessionOf(sessions, rec);
    return s && !s.exited ? s : undefined;
  };
  for (const rec of listRecords(d.stateDir())) {
    if (rec.workspace !== ws) continue;
    const same =
      rec.id === slug ||
      (rec.displayName ?? "").toLowerCase() === name.toLowerCase();
    const s = same ? live(rec) : undefined;
    if (s)
      throw new AgentError(`agent ${rec.id} is running (${s.name})`, {
        status: 409,
        hints: [`Attach: ${d.cli} sessions attach ${s.name}`],
        running: { id: rec.id, sessionId: s.ref.id },
      });
  }
  return namedIdChoice(d.stateDir(), name);
}

function namedIdChoice(stateDir: string, name: string): string | null {
  const slug = nameSlug(name);
  if (!slug) return null;
  if (!readRecord(stateDir, slug)) return slug;
  const stem = slug.slice(0, 58);
  for (let n = 2; n < 1000; n++) {
    const id = `${stem}-${n}`;
    if (!readRecord(stateDir, id)) return id;
  }
  throw refused(`no free agent id for ${slug}: give one with --id`);
}

export function defaultId(
  stateDir: string,
  persona: string,
  ws: string,
): string {
  const rec = readRecord(stateDir, persona);
  if (!rec) return persona;
  const base = rec.workspace === ws ? persona : `${persona}-${ws}`.slice(0, 64);
  if (base !== persona && !readRecord(stateDir, base)) return base;
  const stem = base.slice(0, 58);
  for (let n = 2; n < 1000; n++) {
    const id = `${stem}-${n}`;
    if (!readRecord(stateDir, id)) return id;
  }
  throw refused(`no free agent id for ${persona}: give one with --id`);
}

function checkId(where: string, id: string): void {
  if (!AGENT_ID_RE.test(id) || AGENTS_RESERVED_KEYS.includes(id))
    throw usage(
      `${where}: --id "${id}" must be letters, digits, ".", "_" or "-" (1-64), ` +
        `and not ${AGENTS_RESERVED_KEYS.join(" or ")}`,
    );
}

interface Launch {
  rec: Omit<AgentRecord, "session" | "startedAt">;
  existing?: boolean;
  argv: string[];
  env: Record<string, string>;
  passthrough?: readonly string[];
  launchEnv?: readonly string[];
  tokenEnv?: string;
  grants: readonly string[];
  binDir?: string;
}

function binDirOf(det: RuntimeDetect): { binDir?: string } {
  return (det.source === "setting" ||
    det.source === "workspace" ||
    det.source === "interactive-shell") &&
    det.path
    ? { binDir: path.dirname(det.path) }
    : {};
}

function capOrThrow(
  d: AgentsResolved,
  e: unknown,
  project?: { key: string },
): never {
  const mine =
    e instanceof HostError && /\(agents\.max_per_project\)$/.test(e.message);
  if (e instanceof HostError && e.code === "cap")
    throw new AgentError(
      mine && project
        ? e.message.replace(/\(agents\.max_per_project\)$/, `(${project.key})`)
        : e.message,
      {
        status: 429,
        code: "cap",
        hints: [
          mine && project
            ? `Stop one of its agents first (\`${d.cli} agents stop <id>\`), or raise ${project.key}.`
            : `Stop one first (\`${d.cli} agents stop <id>\`), or raise agents.max_concurrent.`,
        ],
      },
    );
  throw e;
}

async function startSession(
  d: AgentsResolved,
  c: HostClient,
  launch: Launch,
  old: SessionInfo | undefined,
  extra: Partial<AgentRecord>,
): Promise<{
  rec: AgentRecord;
  info: SessionInfo;
  signInWarning?: string;
  sandboxWarning?: string;
  signingWarning?: string;
}> {
  if (old?.exited) await c.forget(old.ref.id);
  const cfgNow = d.agentsConfig();
  const hold = agentEnvHold(
    d,
    cfgNow.envHold,
    launch.rec.id,
    launch.rec.workspace,
  );
  const signIn = await d.agentSignIn(
    launch.tokenEnv,
    launch.rec.runtime,
    launch.rec.cwd,
  );
  const tty = d.stdout.isTTY;
  const minted = mintActorToken(d.stateDir(), {
    agentId: launch.rec.id,
    workspace: launch.rec.workspace,
    grants: launch.grants,
    sessionName: launch.rec.sessionName,
  });
  let info: SessionInfo;
  let box: SandboxWrap;
  let legacy = false;
  let sessionTmp: string | undefined;
  let signing: AgentSigning | undefined;
  let signingWarning: string | undefined;
  try {
    const tokenFile = writeActorTokenFile(
      d.stateDir(),
      launch.rec.id,
      minted.token,
    );
    try {
      signing = d.agentSigning(launch.rec.cwd);
      hold.own.push(...Object.keys(agentGitEnv(signing)));
      if (signing?.made)
        signingWarning = `${launch.rec.id} signs its commits with the agents' new SSH key. GitHub shows them Verified once you add it: ${signingKeyAddLine(signing)}`;
    } catch (e) {
      signingWarning = `${launch.rec.id}'s commits can't be signed with the agents' key: ${e instanceof Error ? e.message : String(e)}`;
    }
    rewriteEnvHold(d, launch.rec.id, hold, agentGitEnv(signing));
    legacy =
      launch.existing === true &&
      isFromBefore(launch.rec as AgentRecord) &&
      !sandboxSetByPerson(d.agentsConfig(), launch.rec.id);
    box = legacy
      ? {
          applied: false,
          argv: launch.argv,
          env: {},
          reason: LEGACY_SANDBOX_REASON,
        }
      : (() => {
          removeSessionTmp(launch.rec.sessionTmp, d.sessionTmpBase);
          if (sandboxSetting(d.agentsConfig(), launch.rec.id)) {
            try {
              sessionTmp = d.sessionTmp();
            } catch {
              sessionTmp = undefined;
            }
          }
          const w = d.agentSandbox(launch.argv, launch.rec.id, sessionTmp);
          if (!w.applied) {
            removeSessionTmp(sessionTmp, d.sessionTmpBase);
            sessionTmp = undefined;
          }
          return w;
        })();
    if (!box.applied && sandboxRequired(d.agentsConfig(), launch.rec.id))
      throw refused(
        `agents start: ${launch.rec.id} needs the agent sandbox (agents.sandbox: required), and it can't apply here: ${box.reason ?? "no sandbox"}`,
        [`\`${d.cli} agents doctor\` shows why.`],
        409,
      );
    let projectCap: { limit: number; key: string };
    try {
      projectCap = projectAgentCap(
        launch.rec.workspace,
        d.agentsConfig().maxPerProject ?? 0,
      );
    } catch (e) {
      throw usage(`agents start: ${(e as Error).message}`);
    }
    info = await c
      .start(
        {
          name: launch.rec.sessionName,
          cwd: launch.rec.cwd,
          argv: box.argv,
          env: agentSessionEnv(
            d.env,
            { envPassthrough: launch.passthrough, launchEnv: launch.launchEnv },
            launch.env,
            launch.rec.id,
            tokenFile,
            launch.binDir ? [launch.binDir] : [],
            { ...agentGitEnv(signing), ...box.env },
            signIn.env,
            hold,
          ),
          cols: (tty && d.stdout.columns) || 80,
          rows: (tty && d.stdout.rows) || 24,
        },
        {
          limit: d.maxConcurrent(),
          pool: "agents",
          project: launch.rec.workspace,
          projectLimit: projectCap.limit,
        },
      )
      .catch((e: unknown) => capOrThrow(d, e, projectCap));
  } catch (e) {
    revokeActorToken(d.stateDir(), minted.key);
    removeActorTokenFile(d.stateDir(), launch.rec.id);
    removeSessionTmp(sessionTmp, d.sessionTmpBase);
    throw e;
  }
  bindActorSession(d.stateDir(), minted.key, info.ref.id);
  const rec: AgentRecord = {
    ...launch.rec,
    session: { backend: info.ref.backend, id: info.ref.id },
    startedAt: info.startedAt,
    grants: [...launch.grants],
    ...extra,
  };
  const denV = engineVersion();
  if (denV) rec.denVersion = denV;
  else delete rec.denVersion;
  if (sessionTmp) rec.sessionTmp = sessionTmp;
  else delete rec.sessionTmp;
  delete rec.stoppedAt;
  delete rec.endedAt;
  delete rec.exitCode;
  delete rec.interruptedAt;
  delete rec.restartFailed;
  delete rec.trustAsked;
  delete rec.trustDeclined;
  delete rec.startedIn;
  rec.envHold = envHoldMark(hold.on);
  if (signIn.account) rec.signIn = { ...signIn.account };
  else delete rec.signIn;
  rec.sandbox = box.applied
    ? { applied: true, ...(box.tool ? { tool: box.tool } : {}) }
    : {
        applied: false,
        ...(legacy ? { legacy: true as const } : {}),
        ...(box.reason ? { reason: box.reason } : {}),
      };
  writeRecord(d.stateDir(), rec);
  return {
    rec,
    info,
    ...(signIn.warning ? { signInWarning: signIn.warning } : {}),
    ...(box.applied
      ? {}
      : {
          sandboxWarning: `${rec.id} runs outside the agent sandbox (Den's state is writable to it): ${box.reason ?? "no sandbox here"}`,
        }),
    ...(signingWarning ? { signingWarning } : {}),
  };
}

/* eslint-disable no-control-regex */
const TERMINAL_ESCAPE =
  /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()*+\-./][ -~]|\x1b[0-9:;<=>?@-Z\\-_]/g;
/* eslint-enable no-control-regex */

export function plainLines(text: string): string[] {
  return (
    text
      .replace(TERMINAL_ESCAPE, "")
      .split(/\r?\n/)
      .map((l) => l.slice(l.lastIndexOf("\r") + 1))
      // eslint-disable-next-line no-control-regex
      .map((l) => l.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "").trimEnd())
      .filter((l) => l.trim())
  );
}

export interface EarlyExit {
  exitCode?: number;
  tail: string[];
  said: string;
  sessionName: string;
}

async function exitedAtOnce(
  d: AgentsResolved,
  c: HostClient,
  info: SessionInfo,
): Promise<EarlyExit | null> {
  const deadline = Date.now() + d.exitWatchMs;
  while (Date.now() < deadline) {
    await new Promise((r) =>
      setTimeout(r, Math.min(EXIT_POLL_MS, Math.max(0, deadline - Date.now()))),
    );
    const s = (await c.list()).find((x) => x.ref.id === info.ref.id);
    if (!s) return null;
    if (!s.exited) continue;
    if (s.exitCode === 0) return null;
    const lines = plainLines(
      (await c.scrollback(s.ref.id, 64 * 1024)).toString("utf-8"),
    );
    const tail = lines.slice(-EXIT_TAIL_LINES).map((l) => redactSecrets(l));
    return {
      ...(s.exitCode === undefined ? {} : { exitCode: s.exitCode }),
      tail,
      said: lines.join("\n"),
      sessionName: s.name,
    };
  }
  return null;
}

function subagentsField(
  rt: Runtime,
  persona: Persona,
  cfg: ResolvedAgentsConfig,
): Pick<AgentRecord, "subagents"> {
  if (!rt.subagentModel) return {};
  const e = effectiveSubagentModel(persona, cfg.subagents);
  return {
    subagents: { ...(e.model ? { model: e.model } : {}), from: e.from },
  };
}

function launchInput(
  d: AgentsResolved,
  cfg: ResolvedAgentsConfig,
  persona: Persona,
  ws: string,
  id: string,
  model: string | undefined,
  bin?: string,
  only?: readonly string[],
  perms: { permission?: PermissionIntent; allow?: string[] } = {},
  runtimeId?: string,
): LaunchInput {
  const grants = only ? [...only] : (cfg.agents[id]?.grants ?? []);
  for (const g of grants)
    if (!d.workspaceExists(g))
      throw refused(
        `agents.${id}.grants: project "${g}" does not exist`,
        [],
        422,
      );
  const dir = d.workspaceDir(ws);
  if (!fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory())
    throw refused(`project ${ws}'s directory ${dir} does not exist`);
  const after = effectiveRotation(
    d,
    cfg,
    { id, persona: persona.id, workspace: ws, cwd: dir },
    persona,
  ).afterCompactions;
  const ownEdgeKeys = edgeKeyDirs(d.distRoot());
  const ownEdgeDeny = narrowEdgeDirs(ownEdgeKeys, [
    path.resolve(d.stateDir()),
    path.resolve(d.distRoot()),
    path.resolve(dir),
  ]);
  const reg = registryDir({ ...process.env, ...d.env });
  const others = (() => {
    try {
      registerInstall(reg, {
        stateDir: d.stateDir(),
        edgeKeyDirs: ownEdgeKeys,
      });
    } catch {
      /* empty */
    }
    return listOtherInstalls(reg, {
      ownStateDir: d.stateDir(),
      home: { ...process.env, ...d.env }.HOME,
      protect: [d.distRoot(), dir],
    });
  })();
  return {
    persona,
    workspace: { name: ws, dir },
    agentId: id,
    worktree: dir,
    ...(model ? { model } : {}),
    mcp: agentMcp(d, ws, id, grants),
    filesDir: agentFilesDir(d.stateDir(), id),
    stateDir: d.stateDir(),
    ...(agentsMayReadTrail(cfg, d.stateDir()) ? { trailReadable: true } : {}),
    otherStateDirs: [
      ...new Set([
        ...listAnnounced(announceDir(), { ownStateDir: d.stateDir() }).map(
          (a) => a.stateDir,
        ),
        ...others.map((o) => o.stateDir),
      ]),
    ],
    repoDirs: [
      ...new Set(
        [ws, ...grants].flatMap((w) => {
          try {
            return d
              .workspaceServices(w)
              .map((s) => s.path)
              .filter((p) => !!p && path.isAbsolute(p));
          } catch {
            return [];
          }
        }),
      ),
    ],
    playwrightAuthDir: path.join(d.distRoot(), PLAYWRIGHT_AUTH_DIR),
    testAnnounceDir: announceDir(),
    installRegistryDir: reg,
    personConfigDir: path.join(d.distRoot(), "config", "local"),
    edgeKeyDirs: [
      ...new Set([...ownEdgeDeny, ...others.flatMap((o) => o.edgeKeyDirs)]),
    ],
    distConfigFile: path.join(d.distRoot(), product().configFile),
    env: d.env,
    ...(bin ? { bin } : {}),
    ...(() => {
      const sub = effectiveSubagentModel(persona, cfg.subagents);
      return sub.model ? { subagentModel: sub.model } : {};
    })(),
    ...(cfg.subagents?.claudeAiConnectors ? { claudeAiConnectors: true } : {}),
    envHold: {
      ...agentEnvHold(d, cfg.envHold, id, ws),
      guard: cfg.envHold?.guard ?? true,
      mask: envMaskArgs(cfg.envHold ?? defaultEnvHold()),
    },
    ...(() => {
      try {
        const a = writeApiOnlyRules(d.stateDir());
        return a ? { apiOnly: a } : {};
      } catch {
        return {};
      }
    })(),
    rotateAfter: after,
    ...skillPacksFor(d, cfg, persona, id, runtimeId),
    ...(perms.permission ? { permission: perms.permission } : {}),
    ...(perms.allow?.length ? { allow: [...perms.allow] } : {}),
    ...(isServerScope(ws) ? { denToolsAllowed: true } : {}),
    webUrl: safeWebUrl(d),
    attention: {
      base: d.denBase(),
      call: hookCallSettings(readUserConfig),
    },
  };
}

function skillPacksFor(
  d: AgentsResolved,
  cfg: ResolvedAgentsConfig,
  persona: Persona,
  id: string,
  runtimeId: string | undefined,
): Pick<LaunchInput, "skillPacks"> {
  if (!runtimeId) return {};
  const env = { ...process.env, ...d.env };
  try {
    const got = agentSkillPacks({
      stateDir: d.stateDir(),
      runtimeId,
      install: readSkillPacksConfig(cfg.skillPacks?.den, cfg.skillPacks?.user),
      persona: persona.skillPacks,
      agent: cfg.agents[id]?.skillPacks,
      claudeConfigDir:
        env.CLAUDE_CONFIG_DIR ?? path.join(env.HOME ?? os.homedir(), ".claude"),
    });
    return got.packs.length ? { skillPacks: got.packs } : {};
  } catch (e) {
    throw refused(`agent ${id}: ${(e as Error).message}`, [], 422);
  }
}

export function agentEnvHold(
  d: Pick<AgentsResolved, "stateDir" | "env"> & {
    workspaceEnvAllow?: (ws: string) => unknown;
  },
  s: EnvHoldSettings | undefined,
  id: string,
  ws: string,
): { on: boolean; hold: string[]; allow: string[]; own: string[] } {
  const settings = s ?? defaultEnvHold();
  const on = holdOnAtStart(readRecord(d.stateDir(), id), settings);
  let project: string[] = [];
  try {
    project = checkProjectEnvAllow(
      ws,
      (d.workspaceEnvAllow ?? workspaceEnvAllowOf)(ws),
    );
  } catch {
    project = [];
  }
  return {
    on,
    hold: on ? [...settings.hold] : [],
    allow: envAllowedFor(settings, id, project),
    own: [
      AGENT_ACTOR_ENV,
      ACTOR_TOKEN_FILE_ENV,
      ...Object.keys(installLocationEnv(d.env)),
    ],
  };
}

function rewriteEnvHold(
  d: Pick<AgentsResolved, "stateDir">,
  id: string,
  hold: { hold: string[]; allow: string[]; own: string[] },
  git: Record<string, string>,
): void {
  const filesDir = agentFilesDir(d.stateDir(), id);
  const file = path.join(filesDir, ENV_HOLD_FILE);
  if (!fs.existsSync(file)) return;
  writeRuntimeFiles(filesDir, {
    [file]: envHoldScript(hold.hold, hold.allow, hold.own, git),
  });
}

function workspaceEnvAllowOf(ws: string): unknown {
  const e = workspaceEntryRaw(ws) as
    | { agents?: { env_allow?: unknown } }
    | undefined;
  return e?.agents?.env_allow;
}

export function launchModel(
  model: string | undefined,
  version: string | undefined,
): string | undefined {
  return version && version !== "latest" ? version : model;
}

export function catalogModel(
  runtimeId: string,
  model: string | undefined,
  version: string | undefined,
): { model: string; version: string } | null {
  if (!model) return null;
  const rt = getRuntime(runtimeId);
  const models = rt?.models?.() ?? [];
  if (!rt?.fullModel || models.some((m) => m.id === model)) return null;
  try {
    const c = checkModelChoice(
      { id: rt.id, models, fullModel: rt.fullModel },
      model,
      version ?? "latest",
    );
    return c.model && c.model !== model
      ? { model: c.model, version: c.version }
      : null;
  } catch {
    return null;
  }
}

function healModel(d: AgentsResolved, rec: AgentRecord): AgentRecord {
  const c = catalogModel(rec.runtime, rec.model, rec.version);
  if (!c) return rec;
  const next = { ...rec, ...c };
  try {
    writeRecord(d.stateDir(), next);
  } catch {
    /* empty */
  }
  return next;
}

function allowedFor(
  d: AgentsResolved,
  persona: Persona,
  extras: readonly string[],
): string[] {
  const preset = rolePreset(registries(d).roles, persona.role);
  return [...new Set([...preset, ...extras])];
}

function launchAfter(rt: Runtime, input: LaunchInput): number {
  return rt.firstPrompt ? (input.rotateAfter ?? 0) : 0;
}

function ptyOrRefuse(d: AgentsResolved): void {
  const pty = d.pty();
  if (!pty.available)
    throw refused(
      `${DEN_PTY_ID} is unavailable: ${pty.reason}`,
      [`\`${d.cli} doctor\` shows the session backend's state.`],
      503,
    );
}

function launchOrThrow<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof LaunchError) throw refused(e.message, [], 422);
    throw e;
  }
}

function measureInstructions(
  d: AgentsResolved,
  rt: Runtime,
  at: { cwd: string; filesDir: string; model?: string; version?: string },
): string[] {
  if (!rt.instructionFiles) return [];
  const env = d.env;
  try {
    const s = d.contextWatch();
    const c = instructionCheck(rt.instructionFiles(at.cwd, env), at.cwd, {
      sharePercent: s.sharePercent,
      contextTokens: contextTokensFor(at.model, at.version, s.contextTokens),
      home: env.HOME,
    });
    writeInstructionCheck(at.filesDir, c);
    return c.over ? [instructionWarning(c)] : [];
  } catch {
    return [];
  }
}

export interface Started {
  rec: AgentRecord;
  info: SessionInfo;
  warnings: string[];
  early: EarlyExit | null;
}

export interface StartRequest {
  workspace: string;
  persona: string;
  runtime?: string;
  model?: string;
  id?: string;
  version?: string;
  permission?: string;
  allow?: unknown;
  name?: unknown;
  folder?: string;
  strict?: boolean;
  repo?: string | null;
}

export function workspacePermissionOf(
  d: AgentsResolved,
  ws: string,
): PermissionIntent | undefined {
  const v = d.workspacePermission(ws);
  if (v === undefined || v === null) return undefined;
  try {
    return checkIntent(v, workspacePermissionKey(ws));
  } catch (e) {
    throw usage(`agents start: ${(e as Error).message}`);
  }
}

export function installPermissionOf(
  d: AgentsResolved,
): PermissionIntent | undefined {
  const v = d.installPermission();
  if (v === undefined || v === null) return undefined;
  try {
    return checkIntent(v, "agents.default_mode");
  } catch (e) {
    throw usage(`agents start: ${(e as Error).message}`);
  }
}

export function followedPermissionOf(
  d: AgentsResolved,
  ws: string,
): PermissionIntent | undefined {
  return workspacePermissionOf(d, ws) ?? installPermissionOf(d);
}

interface Choices {
  model?: string;
  version: string;
  permission?: PermissionIntent;
  extras: string[];
  overrides: Override[];
}

function startChoices(
  req: StartRequest,
  persona: Persona,
  rt: Runtime,
  wsPermission?: PermissionIntent,
): Choices {
  const where = "agents start";
  const models = rt.models?.() ?? [];
  const overrides: Override[] = [];
  const personaRt = persona.runtime ?? DEFAULT_RUNTIME_ID;
  if (req.runtime && req.runtime !== personaRt) overrides.push("runtime");
  const sameRt = rt.id === personaRt;
  const personaModel = sameRt ? persona.model : undefined;
  const personaVersion = (sameRt && persona.version) || "latest";
  let model = req.model ?? personaModel;
  let version =
    req.version ??
    (req.model === undefined || req.model === personaModel
      ? personaVersion
      : "latest");
  if (req.model !== undefined && req.strict && !models.length)
    throw usage(`${where}: ${rt.id} takes no model choice from Den`);
  if (req.version !== undefined && req.version !== "latest" && !models.length)
    throw usage(`${where}: ${rt.id} takes no model version from Den`);
  if (
    models.length &&
    (req.strict || req.version !== undefined) &&
    (req.model !== undefined || req.version !== undefined)
  )
    try {
      const c = checkModelChoice(
        { id: rt.id, models, fullModel: rt.fullModel },
        model,
        version,
      );
      model = c.model;
      version = c.version;
    } catch (e) {
      throw usage(`${where}: ${(e as Error).message}`);
    }
  const named = catalogModel(rt.id, model, version);
  if (named) {
    model = named.model;
    version = named.version;
  }
  if (req.model !== undefined && req.model !== personaModel)
    overrides.push("model");
  if (version !== personaVersion) overrides.push("version");
  let permission: PermissionIntent | undefined;
  if (req.permission !== undefined) {
    try {
      permission = checkIntent(req.permission, "permission");
    } catch (e) {
      throw usage(`${where}: ${(e as Error).message}`);
    }
    if (!rt.permissions)
      throw usage(
        `${where}: ${rt.id} can't take a permission mode from Den yet`,
      );
    if (permission !== intentOf(persona.permissionMode))
      overrides.push("permission");
  } else if (rt.permissions) {
    permission = resolveMode({
      project: wsPermission,
      persona: persona.permissionMode,
    }).mode;
  }
  let extras = persona.allowedCommands;
  if (req.allow !== undefined) {
    try {
      extras = checkCommands(req.allow, "allow");
    } catch (e) {
      throw usage(`${where}: ${(e as Error).message}`);
    }
    if (extras.length && !rt.permissions)
      throw usage(
        `${where}: ${rt.id} can't take allowed commands from Den yet`,
      );
    const same =
      extras.length === persona.allowedCommands.length &&
      extras.every((c) => persona.allowedCommands.includes(c));
    if (!same) overrides.push("allow");
  }
  return {
    ...(model ? { model } : {}),
    version,
    ...(permission ? { permission } : {}),
    extras: [...extras],
    overrides,
  };
}

interface StartMore {
  firstPrompt?: string;
  rotations?: AgentRecord["rotations"];
  beforeLaunch?: () => void;
  bringIn?: { token: string; cwd: string; outside?: boolean };
}

export function startFolder(
  d: AgentsResolved,
  ws: string,
  folder: string,
): string {
  const where = "agents start";
  if (typeof folder !== "string" || !folder.trim() || folder.length > 4096)
    throw usage(`${where}: folder must be a path`);
  const dir = path.resolve(d.workspaceDir(ws), folder.trim());
  let real: string;
  try {
    real = fs.realpathSync(dir);
  } catch {
    throw usage(`${where}: folder ${dir} does not exist`, 404);
  }
  if (!fs.statSync(real).isDirectory())
    throw usage(`${where}: folder ${dir} is not a directory`);
  if (!inScope(real, d.workspaceFolders(ws)))
    throw refused(
      `${where}: folder ${dir} is not inside project ${ws}`,
      [],
      403,
    );
  return real;
}

export async function startAgent(
  d: AgentsResolved,
  req: StartRequest,
  more: StartMore = {},
): Promise<Started> {
  const where = "agents start";
  const ws = checkWorkspaceName(where, req.workspace);
  if (!d.workspaceExists(ws))
    throw usage(`${where}: project "${ws}" does not exist`, 404);
  const cfg = agentsConfig(d);
  const all = personas(d, cfg, ws);
  const persona = all.get(req.persona);
  if (!persona)
    throw usage(
      `${where}: no persona "${req.persona}" (personas: ${[...all.keys()].sort().join(", ")})`,
    );
  let given: string | null = null;
  if (req.name !== undefined)
    try {
      given = checkDisplayName(req.name);
    } catch (e) {
      throw usage(`${where}: ${(e as Error).message}`);
    }
  const id =
    req.id ??
    (given ? await namedId(d, given, ws) : null) ??
    defaultId(d.stateDir(), persona.id, ws);
  checkId(where, id);
  if (id === SERVER_AGENT_ID && !isServerScope(ws))
    throw refused(
      `${where}: "${SERVER_AGENT_ID}" is Den's own agent's id; give this one another --id`,
    );
  return lockAgent(d, id, async () => {
    syncCatalog(d);
    const rt = runtimeFor(req.runtime ?? persona.runtime ?? DEFAULT_RUNTIME_ID);
    const det = await availableOrRefuse(d, rt, ws);
    const ch = startChoices(req, persona, rt, followedPermissionOf(d, ws));
    const model = launchModel(ch.model, ch.version);

    const prev = readRecord(d.stateDir(), id);
    if (prev && prev.workspace !== ws)
      throw refused(
        `agent ${id} belongs to project ${prev.workspace}; give this one another --id`,
      );
    const home =
      req.folder === undefined && !more.bringIn && !isServerScope(ws)
        ? defaultAgentFolder(d, ws, req.repo, prev)
        : undefined;
    ptyOrRefuse(d);
    const allow = allowedFor(d, persona, ch.extras);
    const peerName = peerSessionName(d.cli, ws, {
      id,
      displayName: given ?? prev?.displayName ?? persona.displayName,
    });
    const base = launchInput(
      d,
      cfg,
      persona,
      ws,
      id,
      model,
      det.path,
      undefined,
      {
        ...(ch.permission ? { permission: ch.permission } : {}),
        ...(rt.permissions ? { allow } : {}),
      },
      rt.id,
    );
    const hub = await agentHub(d, ws);
    const input = {
      ...base,
      ...(hub ? { mcp: { ...base.mcp, hub } } : {}),
      sessionLabel: peerName,
      ...(more.firstPrompt ? { firstPrompt: more.firstPrompt } : {}),
      ...(req.folder !== undefined && !more.bringIn
        ? { worktree: startFolder(d, ws, req.folder) }
        : home
          ? { worktree: startFolder(d, ws, home) }
          : {}),
      ...(more.bringIn
        ? { worktree: more.bringIn.cwd, resumeToken: more.bringIn.token }
        : {}),
    };
    const unexpressed =
      !rt.permissions && allow.length
        ? [
            `${rt.id} can't take allowed commands from Den yet: ${allow.join(", ")} not applied (it asks as usual)`,
          ]
        : [];

    return withClient(d, async (c) => {
      const sessions = await c.list();
      const old = prev ? sessionOf(sessions, prev) : undefined;
      if (old && !old.exited)
        throw new AgentError(`agent ${id} is running (${old.name})`, {
          status: 409,
          hints: [`Attach: ${d.cli} sessions attach ${old.name}`],
          running: { id, sessionId: old.ref.id },
        });
      const out = more.bringIn
        ? { ...broughtIn(rt, input), resumeToken: more.bringIn.token }
        : launchOrThrow(() => rt.launch(input));
      more.beforeLaunch?.();
      if (fs.existsSync(handoffFile(input.filesDir)))
        archiveHandoff(
          input.filesDir,
          `${new Date().toISOString().replace(/[:.]/g, "-")}-unused`,
        );
      writeRuntimeFiles(input.filesDir, out.files);
      launchRotation(input.filesDir, out.resumeToken, launchAfter(rt, input));
      const sized = measureInstructions(d, rt, {
        cwd: input.worktree,
        filesDir: input.filesDir,
        model: ch.model,
        version: ch.version,
      });
      const { rec, info, signInWarning, sandboxWarning, signingWarning } =
        await startSession(
          d,
          c,
          {
            rec: {
              id,
              persona: persona.id,
              personaOrigin: persona.origin,
              ...(personaHashOf(persona)
                ? { personaHash: personaHashOf(persona) }
                : {}),
              runtime: rt.id,
              ...(ch.model ? { model: ch.model } : {}),
              ...(ch.model ? { version: ch.version } : {}),
              ...(ch.permission ? { permission: ch.permission } : {}),
              ...(req.allow !== undefined ? { allow: ch.extras } : {}),
              ...(ch.overrides.length ? { overrides: ch.overrides } : {}),
              ...subagentsField(rt, persona, cfg),
              skillPackDirs: (input.skillPacks ?? []).map((x) => x.dir),
              workspace: ws,
              cwd: input.worktree,
              ...linkFields(d, ws, input.worktree, req.repo, prev),
              sessionName: sessionName(d.dist, ws, id),
              peerName,
              ...(given
                ? {
                    displayName: given,
                    displayNameAt: new Date().toISOString(),
                  }
                : prev?.displayName
                  ? {
                      displayName: prev.displayName,
                      ...(prev.displayNameAt
                        ? { displayNameAt: prev.displayNameAt }
                        : {}),
                    }
                  : persona.displayName
                    ? { displayName: persona.displayName }
                    : {}),
              ...(out.resumeToken
                ? { resumeToken: out.resumeToken, launched: true }
                : {}),
              ...(more.bringIn
                ? { broughtInAt: new Date().toISOString() }
                : {}),
              ...(auditVia() === "test-person" && !more.bringIn
                ? { testBed: true as const }
                : {}),
              ...(more.bringIn?.outside ? { outside: true } : {}),
            },
            argv: out.argv,
            env: out.env,
            passthrough: rt.envPassthrough,
            launchEnv: rt.launchEnv,
            tokenEnv: rt.signInTokenEnv,
            grants: cfg.agents[id]?.grants ?? [],
            ...binDirOf(det),
          },
          old,
          more.rotations?.length ? { rotations: more.rotations } : {},
        );
      if (!hub) {
        const why = d.hubProblem();
        if (why)
          noteHubMcpInit(d.stateDir(), rec.id, {
            ok: false,
            error: "Den couldn't read its Hub token",
          });
      }
      const early = await exitedAtOnce(d, c, info);
      return {
        rec,
        info,
        warnings: [
          ...(out.warnings ?? []),
          ...unexpressed,
          ...sized,
          ...(signInWarning ? [signInWarning] : []),
          ...(sandboxWarning ? [sandboxWarning] : []),
          ...(signingWarning ? [signingWarning] : []),
        ],
        early,
      };
    });
  });
}

function broughtIn(
  rt: Runtime,
  input: LaunchInput,
): Omit<LaunchOutput, "resumeToken"> {
  const out = launchOrThrow(() => rt.resume?.(input) ?? null);
  if (!out) throw refused(`${rt.id} can't continue a conversation`);
  return out;
}


export interface ListedConversation extends RuntimeConversation {
  runtime: string;
  open: boolean;
  agent?: string;
  suggest?: string;
  lost?: string[];
}

export interface BringInRuntime {
  id: string;
  label: string;
  bringIn: boolean;
  why?: string;
}

function bringInRuntimes(): BringInRuntime[] {
  return runtimeIds().map((id) => {
    const rt = getRuntime(id)!;
    const label = rt.label ?? id;
    return rt.listSessions
      ? { id, label, bringIn: true }
      : {
          id,
          label,
          bringIn: false,
          why: `${label} can't bring in a conversation yet`,
        };
  });
}

export const DEN_STOP_WRITE_MS = 15_000;

function stoppedByDen(d: AgentsResolved): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of listRemovedRecords(d.stateDir())) {
    const at = r.stoppedAt ? Date.parse(r.stoppedAt) : NaN;
    if (r.resumeToken && Number.isFinite(at))
      m.set(`${r.runtime} ${r.resumeToken}`, at);
  }
  return m;
}

export function openOutsideDen(
  lastAt: string,
  stoppedAt: number | undefined,
  now = Date.now(),
): boolean {
  if (!openElsewhere(lastAt, now)) return false;
  if (stoppedAt === undefined) return true;
  const t = Date.parse(lastAt);
  return !(Number.isFinite(t) && Math.abs(t - stoppedAt) <= DEN_STOP_WRITE_MS);
}

function agentByToken(d: AgentsResolved): Map<string, string> {
  const m = new Map<string, string>();
  for (const r of listRecords(d.stateDir()))
    if (r.resumeToken) m.set(`${r.runtime} ${r.resumeToken}`, r.id);
  return m;
}

function projectOf(d: AgentsResolved, cwd: string): string | null {
  for (const ws of d.workspaceNames()) {
    try {
      if (inScope(cwd, d.workspaceFolders(ws))) return ws;
    } catch {
      /* empty */
    }
  }
  return null;
}

const SYSTEM_FOLDERS = [
  "/System",
  "/usr",
  "/bin",
  "/sbin",
  "/etc",
  "/var",
  "/private",
  "/Library",
  "/Applications",
  "/opt",
  "/dev",
];

const insideOf = (p: string, dir: string) => {
  const rel = path.relative(dir, p);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
};

const realOr = (p: string) => {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
};

export function folderRefusal(d: AgentsResolved, cwd: string): string | null {
  const forms = [...new Set([path.resolve(cwd), realOr(cwd)])];
  const state = realOr(d.stateDir());
  if (forms.some((f) => insideOf(f, state) || insideOf(f, d.stateDir())))
    return `${cwd} can't be an agent's folder: it is Den's own state`;
  if (forms.some((f) => f === path.parse(f).root))
    return `${cwd} can't be an agent's folder: it is the root folder`;
  const home = d.env.HOME ? realOr(d.env.HOME) : null;
  if (home && forms.some((f) => insideOf(f, home))) return null;
  if (
    forms.some((f) =>
      SYSTEM_FOLDERS.some((s) => insideOf(f, s) || insideOf(f, realOr(s))),
    )
  )
    return `${cwd} can't be an agent's folder: it is a system folder`;
  return null;
}

function outsideTest(d: AgentsResolved): (cwd: string) => boolean {
  return (cwd) => projectOf(d, cwd) === null && folderRefusal(d, cwd) === null;
}

export function listConversations(
  d: AgentsResolved,
  ws: string,
  runtime?: string,
): {
  runtimes: BringInRuntime[];
  conversations: ListedConversation[];
  outside: ListedConversation[];
} {
  const where = "agents import";
  checkWorkspaceName(where, ws);
  if (!d.workspaceExists(ws))
    throw usage(`${where}: project "${ws}" does not exist`, 404);
  syncCatalog(d);
  if (runtime !== undefined) runtimeFor(runtime);
  const scope = d.workspaceFolders(ws);
  const taken = agentByToken(d);
  const denStops = stoppedByDen(d);
  const suggestFor = personaSuggester(d, ws);
  const now = Date.now();
  const holders = new Map<string, Map<string, number>>();
  const heldBy = (id: string): Map<string, number> => {
    let m = holders.get(id);
    if (!m) {
      m = getRuntime(id)?.openPids?.(d.env) ?? new Map<string, number>();
      holders.set(id, m);
    }
    return m;
  };
  const conversations: ListedConversation[] = [];
  const outside: ListedConversation[] = [];
  const seen = new Set<string>();
  const listed = (id: string, c: RuntimeConversation): ListedConversation => {
    const agent = taken.get(`${id} ${c.id}`);
    const lost = (c.mcp ?? []).filter((m) => m !== d.cli);
    const suggest = suggestFor(c.cwd);
    return {
      ...c,
      runtime: id,
      open:
        heldBy(id).has(c.id) ||
        openOutsideDen(c.lastAt, denStops.get(`${id} ${c.id}`), now),
      ...(agent ? { agent } : {}),
      ...(suggest ? { suggest } : {}),
      ...(lost.length ? { lost } : {}),
    };
  };
  const away = outsideTest(d);
  for (const id of runtimeIds()) {
    if (runtime !== undefined && id !== runtime) continue;
    const rt = getRuntime(id);
    if (!rt?.listSessions) continue;
    for (const c of rt.listSessions(scope, d.env)) {
      if (seen.has(`${id} ${c.id}`)) continue;
      seen.add(`${id} ${c.id}`);
      conversations.push(listed(id, c));
    }
    for (const c of rt.listSessionsWhere?.(away, d.env) ?? []) {
      if (seen.has(`${id} ${c.id}`)) continue;
      seen.add(`${id} ${c.id}`);
      outside.push(listed(id, c));
    }
  }
  conversations.sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  outside.sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  return { runtimes: bringInRuntimes(), conversations, outside };
}

function personaSuggester(
  d: AgentsResolved,
  ws: string,
): (cwd: string) => string | undefined {
  let known: Set<string>;
  try {
    known = new Set(personas(d, agentsConfig(d), ws).keys());
  } catch {
    return () => undefined;
  }
  const recs = listRecords(d.stateDir())
    .filter((r) => r.workspace === ws && known.has(r.persona))
    .sort((a, b) =>
      (b.resumedAt ?? b.startedAt).localeCompare(a.resumedAt ?? a.startedAt),
    );
  const inside = (p: string, dir: string) => {
    const rel = path.relative(dir, p);
    return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
  };
  return (cwd) =>
    (recs.find((r) => inside(r.cwd, cwd) || inside(cwd, r.cwd)) ?? recs[0])
      ?.persona;
}

export interface ImportRequest {
  workspace: string;
  session: string;
  persona: string;
  runtime?: string;
  id?: string;
  model?: string;
  version?: string;
  repo?: string | null;
  outside?: string;
}

function freeId(d: AgentsResolved, persona: string): string {
  if (!readRecord(d.stateDir(), persona)) return persona;
  for (let n = 2; n < 1000; n++) {
    const id = `${persona.slice(0, 58)}-${n}`;
    if (!readRecord(d.stateDir(), id)) return id;
  }
  throw refused(`no free agent id for ${persona}: give one with --id`);
}

export async function runAgentImport(
  d: AgentsResolved,
  a: {
    project: string;
    session: string;
    persona: string;
    runtime?: string;
    sandboxOff?: boolean;
  },
): Promise<
  | { ok: true; id: string; project: string; persona: string }
  | { ok: false; error: string }
> {
  try {
    if (importSandboxOff(d, a.persona) && a.sandboxOff !== true)
      return { ok: false, error: SANDBOX_OFF_SINCE_ASK };
    const s = await importAgent(d, {
      workspace: a.project,
      session: a.session,
      persona: a.persona,
      ...(a.runtime ? { runtime: a.runtime } : {}),
    });
    if (s.early)
      return { ok: false, error: `agent ${s.rec.id} exited at once` };
    return {
      ok: true,
      id: s.rec.id,
      project: a.project,
      persona: s.rec.persona,
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function importAgent(
  d: AgentsResolved,
  req: ImportRequest,
): Promise<Started> {
  const where = "agents import";
  const runtime = req.runtime ?? DEFAULT_RUNTIME_ID;
  const { runtimes, conversations, outside } = listConversations(
    d,
    req.workspace,
    runtime,
  );
  const rt = runtimes.find((r) => r.id === runtime);
  if (!rt?.bringIn)
    throw refused(
      rt?.why ?? `${runtime} can't bring in a conversation`,
      [],
      422,
    );
  let c = conversations.find((x) => x.id === req.session);
  const elsewhere = c
    ? null
    : (getRuntime(runtime)?.conversationCwd?.(req.session, d.env) ?? null);
  let away = false;
  if (
    !c &&
    elsewhere &&
    !inScope(elsewhere, d.workspaceFolders(req.workspace))
  ) {
    if (projectOf(d, elsewhere) !== null)
      throw refused(
        `This conversation belongs to ${elsewhere}, not to project ${req.workspace}`,
        [`List this project's: ${d.cli} agents import -w ${req.workspace}`],
        409,
      );
    const no = folderRefusal(d, elsewhere);
    if (no) throw refused(`${where}: ${no}`, [], 403);
    if (req.outside === undefined)
      throw refused(
        `${where}: this conversation started outside project ${req.workspace}, in ${elsewhere}`,
        [
          `Bring it in from there: ${d.cli} agents import -w ${req.workspace} --session ${req.session} --persona ${req.persona} --outside ${elsewhere}`,
        ],
        409,
      );
    if (realOr(req.outside) !== realOr(elsewhere))
      throw refused(
        `${where}: --outside ${req.outside} isn't the folder this conversation started in (${elsewhere})`,
        [],
        409,
      );
    c = outside.find((x) => x.id === req.session);
    away = true;
  }
  if (!c)
    throw refused(
      `${where}: no ${rt.label} conversation "${req.session}" in project ${req.workspace}'s folder`,
      [`List them: ${d.cli} agents import -w ${req.workspace}`],
      404,
    );
  if (c.agent)
    throw new AgentError(
      `${where}: agent ${c.agent} already continues this conversation`,
      {
        code: "already_agent",
        hints: [
          `Resume it: ${d.cli} agents resume ${c.agent} -w ${req.workspace}`,
        ],
      },
    );
  const holder = getRuntime(runtime)?.openPid?.(c.id, d.env) ?? null;
  if (holder !== null)
    throw new AgentError(openInMessage(holder), {
      code: "open_elsewhere",
      status: 409,
    });
  if (c.open)
    throw new AgentError(OPEN_ELSEWHERE_MESSAGE, { code: "open_elsewhere" });
  if (!fs.statSync(c.cwd, { throwIfNoEntry: false })?.isDirectory())
    throw refused(`${where}: the folder it ran in, ${c.cwd}, is gone`);
  const id = req.id ?? freeId(d, req.persona);
  if (readRecord(d.stateDir(), id))
    throw refused(`${where}: agent ${id} exists; give this one another --id`);
  const model = req.model ?? c.model;
  const was = listRemovedRecords(d.stateDir()).find(
    (r) => r.resumeToken === c.id && r.workspace === req.workspace,
  );
  return startAgent(
    d,
    {
      workspace: req.workspace,
      persona: req.persona,
      runtime,
      id,
      ...(model ? { model } : {}),
      ...(req.model !== undefined && req.version !== undefined
        ? { version: req.version }
        : {}),
      ...(req.model !== undefined ? { strict: true } : {}),
      ...(req.repo !== undefined
        ? { repo: req.repo }
        : was?.project !== undefined
          ? { repo: was.repo ?? null }
          : {}),
    },
    {
      bringIn: { token: c.id, cwd: c.cwd, ...(away ? { outside: true } : {}) },
    },
  );
}


export const NOT_IN_WORKSPACE = "not_in_workspace";

export function agentRecord(
  d: AgentsResolved,
  id: string,
  ws?: string,
): AgentRecord {
  const found = readRecord(d.stateDir(), id);
  if (!found) throw refused(`no agent "${id}"`, [], 404);
  const rec = healModel(d, found);
  if (ws && ws !== rec.workspace)
    throw new AgentError(
      `agent ${id} is in project ${rec.workspace}, not ${ws}`,
      { status: 404, code: NOT_IN_WORKSPACE },
    );
  return rec;
}

export function renameAgent(
  d: AgentsResolved,
  id: string,
  ws: string,
  name: unknown,
): AgentRecord {
  const rec = agentRecord(d, id, ws);
  let checked: string | null;
  try {
    checked = checkDisplayName(name);
  } catch (e) {
    throw usage((e as Error).message);
  }
  const next: AgentRecord = { ...rec };
  if (checked) {
    next.displayName = checked;
    next.displayNameAt = new Date().toISOString();
  } else {
    delete next.displayName;
    delete next.displayNameAt;
  }
  writeRecord(d.stateDir(), next);
  return next;
}

const REPO_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

export function checkRepoName(v: unknown): string {
  if (typeof v !== "string" || !REPO_RE.test(v.trim()))
    throw usage("repo must be a repo's name (as the Services page shows it)");
  return v.trim();
}

export function defaultAgentFolder(
  d: AgentsResolved,
  ws: string,
  repo: string | null | undefined,
  prev: AgentRecord | null | undefined,
): string | undefined {
  const repos = workspaceRepoFolders(d, ws);
  const isDir = (p: string | undefined): p is string =>
    !!p && !!fs.statSync(p, { throwIfNoEntry: false })?.isDirectory();
  if (typeof repo === "string") {
    const dir = repos.get(repo);
    if (!dir)
      throw usage(
        `agents start: project ${ws} has no repo "${repo}" (its repos: ${[...repos.keys()].sort().join(", ") || "none"})`,
        404,
      );
    return dir;
  }
  if (repo === null) return undefined;
  const top = path.resolve(d.workspaceDir(ws));
  if (
    prev?.workspace === ws &&
    isDir(prev.cwd) &&
    !(repos.size && path.resolve(prev.cwd) === top) &&
    inProject(d, ws, prev.cwd)
  )
    return prev.cwd;
  const linked = prev?.repo ? repos.get(prev.repo) : undefined;
  if (isDir(linked)) return linked;
  for (const dir of repos.values()) if (isDir(dir)) return dir;
  return undefined;
}

export type AgentCreateCheck =
  | {
      ok: true;
      summary: string;
      params: Record<string, string>;
      details: string[];
      detailKeys: DetailKey[];
      personOnly?: boolean;
      args: AgentCreateArgs;
    }
  | { ok: false; error: string };

export interface AgentCreateArgs {
  project: string;
  persona: string;
  name?: string;
  runtime?: string;
  mode: PermissionIntent;
  repo?: string;
  folder?: string;
  sandboxOff?: boolean;
}

const INTENT_RANK: Record<PermissionIntent, number> = {
  ask: 0,
  edits: 1,
  auto: 2,
  all: 3,
};

export function checkAgentCreate(
  d: AgentsResolved,
  raw: Record<string, unknown>,
  who: { agent?: string; project?: string } = {},
): AgentCreateCheck {
  const no = (error: string): AgentCreateCheck => ({ ok: false, error });
  const str = (k: string): string | undefined => {
    const v = raw[k];
    if (v === undefined || v === null || v === "") return undefined;
    if (typeof v !== "string") throw usage(`${k} must be text`);
    return v.trim();
  };
  try {
    const ws = checkWorkspaceName("agent_create", str("project"));
    if (!d.workspaceExists(ws)) return no(`no project "${ws}"`);
    if (who.project && !isServerScope(who.project) && who.project !== ws)
      return no(
        `${who.agent ?? "this agent"} works in project ${who.project}: it can add agents there only, not to project ${ws}`,
      );
    const want = str("persona");
    if (!want) return no("persona is required (a persona's id)");
    const persona = personas(d, agentsConfig(d), ws).get(want);
    if (!persona) return no(`no persona "${want}"`);
    const name = str("name");
    if (name !== undefined) checkDisplayName(name);
    const runtime = str("runtime");
    if (runtime !== undefined) runtimeFor(runtime);
    const repo = str("repo");
    const folder = str("folder");
    if (repo !== undefined && folder !== undefined)
      return no("give a repo or folder, not both");
    const cap = followedPermissionOf(d, ws) ?? DEFAULT_INTENT;
    const m = str("mode");
    const mode = m === undefined ? cap : checkIntent(m, "mode");
    if (INTENT_RANK[mode] > INTENT_RANK[cap])
      return no(
        `mode ${mode} is wider than project ${ws}'s (${cap}); ask for ${cap} or stricter`,
      );
    const dir =
      folder !== undefined
        ? startFolder(d, ws, folder)
        : defaultAgentFolder(d, ws, repo, null);
    const repoName =
      repo ??
      (dir
        ? [...workspaceRepoFolders(d, ws)].find(
            ([, f]) => path.resolve(f) === path.resolve(dir),
          )?.[0]
        : undefined);
    const where = repoName
      ? `${ws} › ${repoName}`
      : dir
        ? `${ws} › ${path.relative(d.workspaceDir(ws), dir) || "."}`
        : ws;
    const shown = name ?? persona.displayName ?? persona.id;
    const rt = runtime ?? persona.runtime ?? DEFAULT_RUNTIME_ID;
    const off = createSandboxOff(d, ws, persona.id, name);
    return {
      ok: true,
      ...(off ? { personOnly: true } : {}),
      summary: `start agent ${shown} (${persona.id}) in ${where}, mode ${mode}${runtime ? `, runtime ${runtime}` : ""}`,
      params: { name: shown, persona: persona.id, where, mode },
      ...review([
        rl(`Persona: ${persona.id}`, "ap.det.agent_create.persona", {
          v: persona.id,
        }),
        rl(`Project: ${ws}`, "ap.det.agent_create.project", { v: ws }),
        rl(
          `Folder: ${dir ?? d.workspaceDir(ws)}`,
          "ap.det.agent_create.folder",
          { v: dir ?? d.workspaceDir(ws) },
        ),
        rl(`Runtime: ${rt}`, "ap.det.agent_create.runtime", { v: rt }),
        rl(
          `Mode: ${mode} (the project's: ${cap})`,
          "ap.det.agent_create.mode",
          { mode, cap: String(cap) },
        ),
        ...(off ? [off] : []),
      ]),
      args: {
        project: ws,
        persona: persona.id,
        ...(name !== undefined ? { name } : {}),
        ...(runtime !== undefined ? { runtime } : {}),
        mode,
        ...(repo !== undefined ? { repo } : {}),
        ...(folder !== undefined ? { folder: dir ?? folder } : {}),
        ...(off ? { sandboxOff: true } : {}),
      },
    };
  } catch (e) {
    return no((e as Error).message);
  }
}

function createSandboxOff(
  d: AgentsResolved,
  ws: string,
  persona: string,
  name: string | undefined,
): ReviewLine | null {
  const given = name !== undefined ? checkDisplayName(name) : null;
  const id =
    (given ? namedIdChoice(d.stateDir(), given) : null) ??
    defaultId(d.stateDir(), persona, ws);
  return newAgentSandboxOff(d.agentsConfig(), [id]);
}

export function importSandboxOff(
  d: AgentsResolved,
  persona: string,
): ReviewLine | null {
  return newAgentSandboxOff(d.agentsConfig(), [freeId(d, persona)]);
}

export async function createAgent(
  d: AgentsResolved,
  raw: Record<string, unknown>,
): Promise<
  | { ok: true; id: string; project: string; repo?: string; cwd?: string }
  | { ok: false; error: string }
> {
  const c = checkAgentCreate(d, raw);
  if (!c.ok) return c;
  if (c.personOnly && raw.sandboxOff !== true)
    return { ok: false, error: SANDBOX_OFF_SINCE_ASK };
  const a = c.args;
  const s = await startAgent(d, {
    workspace: a.project,
    persona: a.persona,
    permission: a.mode,
    ...(a.name !== undefined ? { name: a.name } : {}),
    ...(a.runtime !== undefined ? { runtime: a.runtime } : {}),
    ...(a.repo !== undefined ? { repo: a.repo } : {}),
    ...(a.folder !== undefined ? { folder: a.folder } : {}),
  });
  return {
    ok: true,
    id: s.rec.id,
    project: a.project,
    ...(s.rec.repo ? { repo: s.rec.repo } : {}),
    ...(s.rec.cwd ? { cwd: s.rec.cwd } : {}),
  };
}

function inProject(d: AgentsResolved, ws: string, dir: string): boolean {
  try {
    startFolder(d, ws, dir);
    return true;
  } catch {
    return false;
  }
}

export function workspaceRepoFolders(
  d: AgentsResolved,
  ws: string,
): Map<string, string> {
  const out = new Map<string, string>();
  try {
    for (const s of d.workspaceServices(ws)) {
      const repo = s.address.split("/")[0];
      if (!out.has(repo)) out.set(repo, s.path);
    }
  } catch {
    /* empty */
  }
  return out;
}

export function proposeRepo(
  d: AgentsResolved,
  ws: string,
  cwd: string | undefined,
): string | undefined {
  if (!cwd) return undefined;
  const repos = workspaceRepoFolders(d, ws);
  let best: { repo: string; len: number } | undefined;
  for (const [repo, dir] of repos) {
    const rel = path.relative(dir, cwd);
    if (rel.startsWith("..") || path.isAbsolute(rel)) continue;
    if (!best || dir.length > best.len) best = { repo, len: dir.length };
  }
  if (best) return best.repo;
  const parts = new Set(cwd.split(path.sep));
  return [...repos.keys()].find((r) => parts.has(r));
}

function linkFields(
  d: AgentsResolved,
  ws: string,
  cwd: string,
  asked: string | null | undefined,
  prev: AgentRecord | null | undefined,
): Pick<AgentRecord, "project" | "repo" | "subpath"> {
  const repo =
    asked === null
      ? undefined
      : asked !== undefined
        ? asked
        : prev?.project !== undefined
          ? prev.repo
          : proposeRepo(d, ws, cwd);
  return {
    project: ws,
    ...(repo ? { repo } : {}),
    ...(repo && asked === undefined && prev?.repo === repo && prev.subpath
      ? { subpath: prev.subpath }
      : {}),
  };
}

export function setAgentFolder(
  d: AgentsResolved,
  id: string,
  ws: string | undefined,
  to: { repo?: string; folder?: string },
): AgentRecord {
  const rec = agentRecord(
    d,
    id,
    ws ?? readRecord(d.stateDir(), id)?.workspace ?? "",
  );
  if (!rec.stoppedAt)
    throw refused(
      `agent ${id} is running: stop it first (\`${d.cli} agents stop ${id}\`), then change its folder`,
    );
  const { dir, repo } = folderTarget(d, rec.workspace, to);
  const next: AgentRecord = { ...rec, cwd: dir, project: rec.workspace };
  if (repo) next.repo = repo;
  else delete next.repo;
  delete next.subpath;
  delete next.resumeToken;
  writeRecord(d.stateDir(), next);
  return next;
}

function folderTarget(
  d: AgentsResolved,
  ws: string,
  to: { repo?: string; folder?: string },
): { dir: string; repo?: string } {
  let dir: string;
  if (to.repo !== undefined) {
    const repos = workspaceRepoFolders(d, ws);
    const r = repos.get(to.repo);
    if (!r)
      throw usage(
        `agents folder: project ${ws} has no repo "${to.repo}" (its repos: ${[...repos.keys()].sort().join(", ") || "none"})`,
        404,
      );
    dir = startFolder(d, ws, r);
  } else dir = startFolder(d, ws, to.folder ?? "");
  const repo = to.repo ?? proposeRepo(d, ws, dir);
  return { dir, ...(repo ? { repo } : {}) };
}

export type { DetailKey };

function agentLine(shown: string, id: string, project: string): ReviewLine {
  return shown !== id
    ? rl(`Agent: ${shown} (${id}), project ${project}`, "ap.det.agent.whoId", {
        agent: shown,
        id,
        project,
      })
    : rl(`Agent: ${shown}, project ${project}`, "ap.det.agent.who", {
        agent: shown,
        project,
      });
}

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

export interface Stopped {
  rec: AgentRecord;
  session?: SessionInfo;
  stillStopping?: boolean;
}

export async function stopAgent(
  d: AgentsResolved,
  id: string,
  ws?: string,
  opts: {
    wait?: boolean;
    only?: string;
  } = {},
): Promise<Stopped> {
  return lockAgent(d, id, async () => {
    const rec = agentRecord(d, id, ws);
    return withClient(d, async (c) => {
      const s = sessionOf(await c.list(), rec);
      if (opts.only && s && !s.exited && s.ref.id !== opts.only)
        throw new HostError(
          "not-found",
          `agent ${rec.id} changed while this waited; nothing stopped`,
        );
      revokeAgentTokens(d.stateDir(), rec.id);
      let live = Boolean(s && !s.exited);
      if (live)
        try {
          await c.kill(s!.ref.id, "TERM");
        } catch (e) {
          if (!(e instanceof HostError && e.code === "exited")) throw e;
          live = false;
        }
      const next = { ...rec, stoppedAt: new Date().toISOString() };
      writeRecord(d.stateDir(), next);
      let stillStopping = false;
      if (live && opts.wait !== false && d.stopWaitMs > 0) {
        const deadline = Date.now() + d.stopWaitMs;
        for (;;) {
          const now = (await c.list()).find((x) => x.ref.id === s!.ref.id);
          if (!now || now.exited) break;
          if (Date.now() >= deadline) {
            stillStopping = true;
            break;
          }
          await new Promise((r) => setTimeout(r, EXIT_POLL_MS));
        }
      }
      if (!stillStopping && next.sessionTmp) {
        removeSessionTmp(next.sessionTmp, d.sessionTmpBase);
        delete next.sessionTmp;
        writeRecord(d.stateDir(), next);
      }
      return {
        rec: next,
        ...(live ? { session: s! } : {}),
        ...(stillStopping ? { stillStopping } : {}),
      };
    });
  });
}

export interface Resumed extends Started {
  fresh: boolean;
  fromHandoff?: string;
  newConversation?: boolean;
  already?: { at: string; note: string };
  relaunched?: { why: string; handoff: string };
}

async function relaunchIfReady(
  d: AgentsResolved,
  id: string,
  ws: string,
): Promise<Resumed | undefined> {
  const rot = rotationOf(d, agentRecord(d, id, ws));
  if (!rot?.ready || (rot.onDue !== "auto" && !rot.relaunchWanted))
    return undefined;
  const r = await relaunchAgent(d, id, ws, {
    ...(rot.onDue === "auto" ? { auto: true } : {}),
  });
  const { why, handoff, reason: _reason, ...started } = r;
  return {
    ...started,
    fresh: true,
    newConversation: true,
    relaunched: { why, handoff },
  };
}

export function alreadyRestartedNote(at: string): string {
  return `restarted by another request at ${new Date(at).toLocaleString()}; same conversation`;
}

export function resumeGrants(
  rec: AgentRecord,
  cfg: ResolvedAgentsConfig,
): string[] {
  const now = cfg.agents[rec.id]?.grants ?? [];
  if (!rec.grants) return [...now];
  return rec.grants.filter((g) => now.includes(g));
}

function resumeWhereRefusal(
  d: AgentsResolved,
  rt: ReturnType<typeof runtimeFor>,
  rec: AgentRecord,
  denPids: number[],
): { message: string; status: number } | null {
  const where = `agents resume ${rec.id}`;
  if (!fs.statSync(rec.cwd, { throwIfNoEntry: false })?.isDirectory())
    return { message: `${where}: its folder ${rec.cwd} is gone`, status: 409 };
  const token = rec.resumeToken;
  if (!token) return null;
  const ran = rt.conversationCwd?.(token, d.env) ?? null;
  if (ran && realOr(ran) !== realOr(rec.cwd))
    return {
      message: `${where}: the conversation ran in ${ran}, not in ${rec.cwd}`,
      status: 409,
    };
  const holder = rt.openPid?.(token, d.env, denPids) ?? null;
  if (holder !== null) return { message: openInMessage(holder), status: 409 };
  return null;
}

export async function resumeAgent(
  d: AgentsResolved,
  id: string,
  ws?: string,
): Promise<Resumed> {
  return lockAgent(d, id, async () => {
    const rec = agentRecord(d, id, ws);
    syncCatalog(d);
    const rt = runtimeFor(rec.runtime);
    const why = resumeRefusal(rec);
    if (why)
      throw refused(why, [
        `Start fresh: ${d.cli} agents start -w ${rec.workspace} --persona ${rec.persona} --id ${rec.id}`,
      ]);
    const rot = rotationOf(d, rec);
    if (rot?.ready && rot.onDue !== "off")
      throw new AgentError(
        `agent ${rec.id} rotated after ${reasonText(rot.due!, rot.compactions)}: its conversation is not resumed`,
        {
          code: "rotated",
          hints: [
            `Relaunch from handoff: ${d.cli} agents relaunch ${rec.id}`,
            `Start fresh: ${d.cli} agents start -w ${rec.workspace} --persona ${rec.persona} --id ${rec.id}`,
          ],
        },
      );
    const cfg = agentsConfig(d);
    const grants = resumeGrants(rec, cfg);
    const persona = personas(d, cfg, rec.workspace).get(rec.persona);
    if (!persona)
      throw refused(`agent ${rec.id}'s persona "${rec.persona}" is gone`);
    const det = await availableOrRefuse(d, rt, rec.workspace);
    ptyOrRefuse(d);
    return withClient(d, async (c) => {
      const sessions = await c.list();
      const old = sessionOf(sessions, rec);
      if (old && !old.exited)
        throw refused(`agent ${rec.id} is running (${old.name})`, [
          `Attach: ${d.cli} sessions attach ${old.name}`,
        ]);
      const no = resumeWhereRefusal(
        d,
        rt,
        rec,
        sessions.filter((s) => !s.exited).map((s) => s.pid),
      );
      if (no) throw refused(no.message, [], no.status);
      const permission = permissionNow(d, rec, persona, rt);
      const input = launchInput(
        d,
        cfg,
        persona,
        rec.workspace,
        rec.id,
        launchModel(rec.model, rec.version),
        det.path,
        grants,
        {
          ...(permission ? { permission } : {}),
          ...(rt.permissions
            ? {
                allow: allowedFor(
                  d,
                  persona,
                  rec.allow ?? persona.allowedCommands,
                ),
              }
            : {}),
        },
        rt.id,
      );
      const peerName = peerSessionName(d.cli, rec.workspace, rec);
      const hub = await agentHub(d, rec.workspace);
      const at = {
        ...input,
        ...(hub ? { mcp: { ...input.mcp, hub } } : {}),
        sessionLabel: peerName,
        worktree: rec.cwd,
        ...(rec.resumeToken ? { resumeToken: rec.resumeToken } : {}),
      };
      const token = rec.resumeToken;
      const onDisk =
        rt.conversationExists && token
          ? rt.conversationExists(token, d.env)
          : undefined;
      const known =
        onDisk === undefined
          ? launchedFromHandoff(rec) ||
            Boolean(rec.launched) ||
            !old ||
            Boolean(old.prompted)
          : onDisk ||
            (Boolean(old?.prompted) && !rec.trustAsked && !rec.trustDeclined);
      const handoff = rt.firstPrompt ? newestHandoff(input.filesDir) : null;
      let usedHandoff: string | undefined;
      const launchAs = (asFresh: boolean, newId = false) => {
        const { resumeToken: _same, ...withoutId } = at;
        const fresh = {
          ...(newId ? withoutId : at),
          ...(handoff
            ? {
                firstPrompt: resumeHandoffPrompt(
                  handoff.text,
                  new Date(),
                  personTimeZone(),
                ),
              }
            : {}),
        };
        const out = launchOrThrow<
          (Omit<LaunchOutput, "resumeToken"> & { resumeToken?: string }) | null
        >(() => (asFresh ? rt.launch(fresh) : rt.resume!(at)));
        if (!out) throw refused(`agent ${rec.id} has nothing to resume`);
        usedHandoff = asFresh && handoff ? handoff.file : undefined;
        writeRuntimeFiles(input.filesDir, out.files);
        launchRotation(
          input.filesDir,
          newId ? (out.resumeToken ?? token) : token,
          launchAfter(rt, input),
        );
        const sized = measureInstructions(d, rt, {
          cwd: rec.cwd,
          filesDir: input.filesDir,
          model: rec.model,
          version: rec.version,
        });
        return sized.length
          ? { ...out, warnings: [...(out.warnings ?? []), ...sized] }
          : out;
      };
      const { session: _s, startedAt: _t, resumedAt: _r, ...base } = rec;
      const run = async (
        asFresh: boolean,
        prior: SessionInfo | undefined,
        newId = false,
      ) => {
        const out = launchAs(asFresh, newId);
        const {
          rec: next,
          info,
          signInWarning,
          sandboxWarning,
          signingWarning,
        } = await startSession(
          d,
          c,
          {
            rec: {
              ...base,
              ...(permission ? { permission } : {}),
              ...subagentsField(rt, persona, cfg),
              skillPackDirs: (input.skillPacks ?? []).map((x) => x.dir),
              cwd: rec.cwd,
              peerName,
              ...(token ? { launched: true } : {}),
              ...(newId && out.resumeToken
                ? { resumeToken: out.resumeToken }
                : {}),
            },
            argv: out.argv,
            env: out.env,
            passthrough: rt.envPassthrough,
            launchEnv: rt.launchEnv,
            tokenEnv: rt.signInTokenEnv,
            grants,
            ...binDirOf(det),
            existing: true,
          },
          prior,
          asFresh ? {} : { resumedAt: new Date().toISOString() },
        );
        const early = await exitedAtOnce(d, c, info);
        return {
          out,
          next,
          info,
          early,
          signInWarning,
          sandboxWarning,
          signingWarning,
        };
      };
      let fresh = !known && Boolean(token);
      let newConversation = false;
      let r = await run(fresh, old);
      const said = r.early?.said ?? "";
      const other = fresh
        ? rt.launchFailures?.idInUse?.test(said)
        : rt.launchFailures?.noConversation?.test(said);
      if (r.early && other && token) {
        const first = r;
        fresh = !fresh;
        revokeAgentTokens(d.stateDir(), rec.id);
        r = await run(
          fresh,
          (await c.list()).find((x) => x.ref.id === first.info.ref.id),
        );
        if (r.early && onDisk === false) {
          const second = r;
          fresh = true;
          revokeAgentTokens(d.stateDir(), rec.id);
          r = await run(
            true,
            (await c.list()).find((x) => x.ref.id === second.info.ref.id),
            true,
          );
          if (!r.early) newConversation = true;
        }
        if (r.early)
          throw new AgentError(
            `agent ${rec.id}: conversation ${token} could not be continued or started (${rt.id} exited at once both ways: ${[...first.early!.tail, ...r.early.tail].slice(-4).join(" / ") || "no output"})`,
            {
              status: 502,
              code: "resume_failed",
              hints: [
                `Start fresh: ${d.cli} agents start -w ${rec.workspace} --persona ${rec.persona} --id ${rec.id} (a new conversation)`,
              ],
            },
          );
      }
      const from = fresh && !r.early ? usedHandoff : undefined;
      if (from && from === handoffFile(input.filesDir))
        try {
          archiveHandoff(
            input.filesDir,
            `${new Date().toISOString().replace(/[:.]/g, "-")}-${token ?? "conversation"}`,
          );
        } catch {
          /* empty */
        }
      return {
        rec: r.next,
        info: r.info,
        warnings: [
          ...(r.out.warnings ?? []),
          ...(r.signInWarning ? [r.signInWarning] : []),
          ...(r.sandboxWarning ? [r.sandboxWarning] : []),
          ...(r.signingWarning ? [r.signingWarning] : []),
        ],
        early: r.early,
        fresh,
        ...(from ? { fromHandoff: from } : {}),
        ...(newConversation ? { newConversation: true } : {}),
      };
    });
  });
}


export const PERSONA_BUSY = "busy";

export interface PersonaRequest {
  persona: string;
  model?: string;
  version?: string;
  when?: "now" | "after-turn";
  by?: string;
}

export interface PersonaChanged extends Resumed {
  from: string;
}

export const FRESH_NOTE =
  "nothing to resume yet; started fresh (same conversation id, folder and scope)";

export function freshNote(s: {
  fromHandoff?: string;
  newConversation?: boolean;
}): string {
  const where = s.newConversation
    ? "started fresh in a new conversation (its runtime refused the old id)"
    : "started fresh (same conversation id, folder and scope)";
  return s.fromHandoff
    ? `its conversation was never written; ${where}, with its last handoff as the first prompt`
    : s.newConversation
      ? `nothing to resume yet; ${where}`
      : FRESH_NOTE;
}

export const TURN_POLL_MS = 1_000;

async function agentTurnBusy(
  d: AgentsResolved,
  rec: AgentRecord,
  live?: SessionInfo | null,
): Promise<boolean | null> {
  const s =
    live !== undefined
      ? live
      : await withClient(d, async (c) => {
          const x = sessionOf(await c.list(), rec);
          return x && !x.exited ? x : null;
        });
  if (s === null) return false;
  const rt = getRuntime(rec.runtime);
  if (!rt?.turnBusy || !rec.resumeToken) return null;
  let readMaxBytes: number | undefined;
  try {
    readMaxBytes = d.agentsConfig().turnReadMaxBytes;
  } catch {
    /* empty */
  }
  return rt.turnBusy(rec.resumeToken, d.env, {
    readMaxBytes,
    since: liveSince(s, rec),
  });
}

async function agentBusy(
  d: AgentsResolved,
  rec: AgentRecord,
): Promise<boolean | null> {
  const live = await withClient(d, async (c) => {
    const s = sessionOf(await c.list(), rec);
    return s && !s.exited ? s : null;
  });
  if (live === null) return false;
  const busy = await agentTurnBusy(d, rec, live);
  if (busy !== false) return busy;
  return (await agentJob(d, rec, live.pid)) !== null;
}

async function stillBusyWhy(
  d: AgentsResolved,
  rec: AgentRecord,
  where: string,
  waitedMs: number,
  outcome: string,
): Promise<AgentError> {
  const min = Math.round(waitedMs / 60_000);
  if ((await agentTurnBusy(d, rec).catch(() => null)) === false) {
    const job = await agentJob(d, rec).catch(() => null);
    if (job)
      return stillBusy(
        `${where}: agent ${rec.id}: a background job it started is still running (${job.minutes} min) after a wait of ${min} min; ${outcome}`,
      );
  }
  return stillBusy(
    `${where}: agent ${rec.id} was still working after ${min} min; ${outcome}`,
  );
}

function liveSince(s: SessionInfo, rec: AgentRecord): number | undefined {
  for (const t of [s.startedAt, rec.resumedAt, rec.startedAt]) {
    const ms = t ? Date.parse(t) : Number.NaN;
    if (Number.isFinite(ms)) return ms;
  }
  return undefined;
}

export async function agentJob(
  d: AgentsResolved,
  rec: AgentRecord,
  pid?: number | null,
): Promise<{ minutes: number } | null> {
  const rt = getRuntime(rec.runtime);
  if (!rt?.jobPattern) return null;
  const root =
    pid ??
    (await withClient(d, async (c) => {
      const s = sessionOf(await c.list(), rec);
      return s && !s.exited ? s.pid : null;
    }));
  if (root === null || root === undefined) return null;
  const jobs = jobsUnder(root, rt.jobPattern, d.processes());
  if (!jobs.length) return null;
  const secs = Math.max(...jobs.map((j) => j.secs ?? 0));
  return { minutes: Math.round(secs / 60) };
}

export async function agentJobDetail(
  d: AgentsResolved,
  rec: AgentRecord,
  pid?: number | null,
): Promise<{ minutes: number; command: string } | null> {
  const rt = getRuntime(rec.runtime);
  if (!rt?.jobPattern) return null;
  const root =
    pid ??
    (await withClient(d, async (c) => {
      const s = sessionOf(await c.list(), rec);
      return s && !s.exited ? s.pid : null;
    }));
  if (root === null || root === undefined) return null;
  const jobs = jobsUnder(root, rt.jobPattern, d.processes());
  if (!jobs.length) return null;
  const top = jobs.reduce((a, b) => ((b.secs ?? 0) > (a.secs ?? 0) ? b : a));
  return {
    minutes: Math.round((top.secs ?? 0) / 60),
    command: jobCommandOf(top.command),
  };
}

export type RestartState = "now" | "turn" | "job" | "unknown";
export interface RestartPlan {
  id: string;
  workspace: string;
  state: RestartState;
  job?: { command: string; minutes: number };
}
export interface RestartOutcome {
  id: string;
  workspace: string;
  outcome: "restarted" | "job" | "timedOut" | "failed";
  job?: { command: string; minutes: number };
  minutes?: number;
  error?: string;
}

export async function restartStateOf(
  d: AgentsResolved,
  id: string,
  ws: string,
): Promise<RestartPlan> {
  const rec = agentRecord(d, id, ws);
  const base = { id: rec.id, workspace: rec.workspace };
  const live = await withClient(d, async (c) => {
    const s = sessionOf(await c.list(), rec);
    return s && !s.exited ? s : null;
  });
  if (!live) return { ...base, state: "now" };
  const turn = await agentTurnBusy(d, rec, live).catch(() => null);
  if (turn === null) return { ...base, state: "unknown" };
  if (turn) return { ...base, state: "turn" };
  const job = await agentJobDetail(d, rec, live.pid).catch(() => null);
  if (job) return { ...base, state: "job", job };
  return { ...base, state: "now" };
}

export function restartOutcomeOf(
  id: string,
  workspace: string,
  e: unknown,
  waitedMs: number,
): RestartOutcome {
  const err = e as AgentError;
  if (err?.code === "job_running" && err.job)
    return {
      id,
      workspace,
      outcome: "job",
      job: { command: err.job.command ?? "", minutes: err.job.minutes },
    };
  if (err?.code === "still_busy")
    return {
      id,
      workspace,
      outcome: "timedOut",
      minutes: Math.round(waitedMs / 60_000),
    };
  return {
    id,
    workspace,
    outcome: "failed",
    error: e instanceof Error ? e.message : String(e),
  };
}

export async function restartMany(
  d: AgentsResolved,
  agents: readonly { id: string; workspace: string }[],
  o: {
    pollMs?: number;
    maxMs?: number;
    onDone?: (r: RestartOutcome) => void;
    slot?: (id: string, workspace: string) => Promise<() => void>;
    stateOf?: typeof restartStateOf;
    restart?: typeof restartAgent;
  } = {},
): Promise<RestartPlan[]> {
  const plan: RestartPlan[] = [];
  const waited = o.maxMs ?? restartWaitOf(d);
  const stateOf = o.stateOf ?? restartStateOf;
  const restart = o.restart ?? restartAgent;
  for (const a of agents) {
    let p: RestartPlan;
    try {
      p = await stateOf(d, a.id, a.workspace);
    } catch {
      p = { id: a.id, workspace: a.workspace, state: "unknown" };
    }
    plan.push(p);
    if (p.state !== "now" && p.state !== "turn") continue;
    const base = { id: p.id, workspace: p.workspace };
    void restart(d, p.id, p.workspace, "after-turn", {
      ...(o.pollMs !== undefined ? { pollMs: o.pollMs } : {}),
      ...(o.maxMs !== undefined ? { maxMs: o.maxMs } : {}),
      jobStops: true,
      ...(o.slot ? { slot: () => o.slot!(p.id, p.workspace) } : {}),
    }).then(
      () => o.onDone?.({ ...base, outcome: "restarted" }),
      (e: unknown) =>
        o.onDone?.(restartOutcomeOf(p.id, p.workspace, e, waited)),
    );
  }
  return plan;
}

export async function askAboutJob(
  d: AgentsResolved,
  id: string,
  ws: string | undefined,
): Promise<void> {
  const rec = agentRecord(d, id, ws);
  const job = await agentJob(d, rec);
  if (job)
    throw new AgentError(
      `agent ${rec.id}: a background job it started is still running (${job.minutes} min). Restart anyway? That ends the job (--now).`,
      { status: 409, code: "job_running", job },
    );
}

async function jobStopsWait(
  d: AgentsResolved,
  rec: AgentRecord,
): Promise<void> {
  if ((await agentTurnBusy(d, rec).catch(() => null)) !== false) return;
  const job = await agentJobDetail(d, rec).catch(() => null);
  if (job)
    throw new AgentError(
      `agent ${rec.id}: its turn ended, but a background job it started is still running (${job.command}, ${job.minutes} min). Restart now ends the job.`,
      { status: 409, code: "job_running", job },
    );
}

export function restartWaitOf(d: AgentsResolved): number {
  try {
    return d.agentsConfig().restartWaitMs;
  } catch {
    return RESTART_WAIT_MINUTES_DEFAULT * 60_000;
  }
}

function rotationWaitOf(d: AgentsResolved): number {
  try {
    return (
      d.agentsConfig().rotationWaitMs ?? ROTATION_WAIT_MINUTES_DEFAULT * 60_000
    );
  } catch {
    return ROTATION_WAIT_MINUTES_DEFAULT * 60_000;
  }
}

async function leftRunningOf(
  d: AgentsResolved,
  rec: AgentRecord,
  s: SessionInfo,
): Promise<LeftRunning[]> {
  const rt = getRuntime(rec.runtime);
  const out: LeftRunning[] = [];
  const since = liveSince(s, rec);
  try {
    for (const h of rt?.helpers?.(rec, {
      env: d.env,
      settings: helperSettings(d),
      agentLive: true,
      ...(since !== undefined ? { liveSince: since } : {}),
    }) ?? [])
      if (!h.earlier && (h.status === "running" || h.status === "idle"))
        out.push({
          kind: "helper",
          id: h.id,
          what: h.description ?? h.workflow?.label ?? h.type ?? "",
          ...(h.branch ? { branch: h.branch } : {}),
        });
  } catch {
    /* empty */
  }
  try {
    if (rt?.jobPattern && s.pid)
      for (const j of jobsUnder(s.pid, rt.jobPattern, d.processes()))
        out.push({
          kind: "job",
          id: String(j.pid),
          what: `a background shell, running ${Math.round((j.secs ?? 0) / 60)} min`,
        });
  } catch {
    /* empty */
  }
  return out;
}

function lockWaitOf(d: AgentsResolved): number {
  try {
    return d.agentsConfig().lockWaitMs ?? LOCK_WAIT_MINUTES_DEFAULT * 60_000;
  } catch {
    return LOCK_WAIT_MINUTES_DEFAULT * 60_000;
  }
}

async function lockAgent<T>(
  d: AgentsResolved,
  id: string,
  fn: () => Promise<T>,
): Promise<T> {
  try {
    return await withAgentLock(d.stateDir(), id, fn, {
      waitMs: lockWaitOf(d),
    });
  } catch (e) {
    if (e instanceof AgentLockBusy)
      throw new AgentError(e.message, { status: 409, code: "still_busy" });
    throw e;
  }
}

export function personaChangeRefusal(rec: AgentRecord): string | null {
  const rt = getRuntime(rec.runtime);
  if (!rt?.resume)
    return `${rt?.label ?? rec.runtime} can't continue a conversation, so it can't change persona`;
  return resumeRefusal(rec);
}

export async function changePersona(
  d: AgentsResolved,
  id: string,
  ws: string | undefined,
  req: PersonaRequest,
  opts: { pollMs?: number; maxMs?: number } = {},
): Promise<PersonaChanged> {
  const where = "agents persona";
  const rec = agentRecord(d, id, ws);
  const cfg = agentsConfig(d);
  const all = personas(d, cfg, rec.workspace);
  if (!all.get(req.persona))
    throw usage(
      `${where}: no persona "${req.persona}" (personas: ${[...all.keys()].sort().join(", ")})`,
    );
  if (req.persona === rec.persona && req.model === undefined)
    throw usage(`${where}: agent ${rec.id} is already ${rec.persona}`);
  const why = personaChangeRefusal(rec);
  if (why) throw refused(why, [], 422);
  let busy = await agentBusy(d, rec);
  if (busy !== false && req.when === undefined)
    throw new AgentError(
      busy
        ? `agent ${rec.id} is working. Change after this turn, or stop it now?`
        : `agent ${rec.id} is running and Den can't tell whether it is mid-turn. Change after this turn, or stop it now?`,
      {
        status: 409,
        code: PERSONA_BUSY,
        hints: [
          `After this turn: ${d.cli} agents persona ${rec.id} ${req.persona} --after-turn`,
          `Stop it now: ${d.cli} agents persona ${rec.id} ${req.persona} --now`,
        ],
      },
    );
  if (busy === null && req.when === "after-turn")
    throw refused(
      `${where}: Den can't tell when agent ${rec.id}'s turn ends; stop it now instead (--now)`,
    );
  if (req.when !== "after-turn") return switchPersona(d, rec, req, where);
  writeRecord(d.stateDir(), {
    ...rec,
    pendingPersona: {
      to: req.persona,
      since: new Date().toISOString(),
      ...(req.by ? { by: req.by } : {}),
    },
  });
  try {
    const deadline = Date.now() + (opts.maxMs ?? restartWaitOf(d));
    while (busy) {
      if (Date.now() >= deadline)
        throw await stillBusyWhy(
          d,
          agentRecord(d, id, ws),
          where,
          opts.maxMs ?? restartWaitOf(d),
          "nothing changed",
        );
      await new Promise((r) => setTimeout(r, opts.pollMs ?? TURN_POLL_MS));
      busy = await agentBusy(d, agentRecord(d, id, ws));
    }
    return await switchPersona(d, rec, req, where);
  } catch (e) {
    clearPendingPersona(d, rec.id);
    throw e;
  }
}

export async function restartAgent(
  d: AgentsResolved,
  id: string,
  ws: string | undefined,
  when: "now" | "after-turn" = "after-turn",
  opts: {
    pollMs?: number;
    maxMs?: number;
    askIfJob?: boolean;
    jobStops?: boolean;
    slot?: () => Promise<() => void>;
  } = {},
): Promise<Resumed> {
  const where = "agents restart";
  const asked = Date.now();
  const rec = agentRecord(d, id, ws);
  const why = personaChangeRefusal(rec);
  if (why)
    throw refused(
      why.replace("change persona", "restart and keep its conversation"),
      [],
      422,
    );
  const seen = await withClient(d, async (c) => {
    const s = sessionOf(await c.list(), rec);
    return s && !s.exited ? s : undefined;
  });
  let busy = await agentBusy(d, rec);
  if (busy === null && when === "after-turn")
    throw refused(
      `${where}: Den can't tell when agent ${rec.id}'s turn ends; restart it now instead (--now)`,
    );
  if (when === "after-turn" && opts.askIfJob)
    await askAboutJob(d, rec.id, rec.workspace);
  if (when === "after-turn") {
    const deadline = Date.now() + (opts.maxMs ?? restartWaitOf(d));
    while (busy) {
      if (Date.now() >= deadline)
        throw await stillBusyWhy(
          d,
          agentRecord(d, id, ws),
          where,
          opts.maxMs ?? restartWaitOf(d),
          "not restarted",
        );
      if (opts.jobStops) await jobStopsWait(d, agentRecord(d, id, ws));
      await new Promise((r) => setTimeout(r, opts.pollMs ?? TURN_POLL_MS));
      busy = await agentBusy(d, agentRecord(d, id, ws));
    }
  }
  const release = opts.slot ? await opts.slot() : undefined;
  try {
    return await lockAgent(d, rec.id, async () => {
    const cur = agentRecord(d, rec.id, rec.workspace);
    const now = await withClient(d, async (c) =>
      sessionOf(await c.list(), cur),
    );
    const live = now && !now.exited ? now : undefined;
    if (
      live &&
      live.ref.id !== seen?.ref.id &&
      Date.parse(live.startedAt) >= asked - 1_000
    )
      return alreadyRestarted(cur, live);
    if (seen) {
      if (!live)
        throw refused(
          `${where}: agent ${rec.id} stopped while this restart waited; not restarted`,
          [`Resume it: ${d.cli} agents resume ${rec.id}`],
        );
    }
    await notQuarantined(d, cur.runtime, cur.workspace);
    let stopped: Stopped;
    try {
      stopped = await stopAgent(
        d,
        rec.id,
        rec.workspace,
        seen ? { only: seen.ref.id } : {},
      );
    } catch (e) {
      if (!(seen && e instanceof HostError && e.code === "not-found")) throw e;
      const cur = agentRecord(d, rec.id, rec.workspace);
      const now = await withClient(d, async (c) =>
        sessionOf(await c.list(), cur),
      );
      if (
        !now ||
        now.exited ||
        now.ref.id === seen.ref.id ||
        Date.parse(now.startedAt) < asked - 1_000
      )
        throw e;
      return alreadyRestarted(cur, now);
    }
    if (stopped.stillStopping && stopped.session) {
      const mins = Math.round(restartWaitOf(d) / 60_000);
      if (!(await sessionEnded(d, stopped.session.ref.id, restartWaitOf(d)))) {
        const why = `still stopping after ${mins} min`;
        notBackAfterRestart(d, rec.id, rec.workspace, why);
        throw refused(`${where}: agent ${rec.id} is ${why}; not resumed`, [
          `Resume it: ${d.cli} agents resume ${rec.id}`,
        ]);
      }
    }
    let out: Resumed;
    try {
      out =
        (await relaunchIfReady(d, rec.id, rec.workspace)) ??
        (await resumeAgent(d, rec.id, rec.workspace));
    } catch (e) {
      if (stopped.session)
        notBackAfterRestart(d, rec.id, rec.workspace, (e as Error).message);
      else restoreStopped(d, rec.id, rec.workspace, cur.stoppedAt);
      throw e;
    }
    if (out.early && stopped.session)
      notBackAfterRestart(
        d,
        rec.id,
        rec.workspace,
        `exited at once${out.early.exitCode === undefined ? "" : ` (code ${out.early.exitCode})`}`,
      );
    return out;
    });
  } finally {
    release?.();
  }
}

async function sessionEnded(
  d: AgentsResolved,
  ref: string,
  maxMs: number,
): Promise<boolean> {
  const deadline = Date.now() + maxMs;
  return withClient(d, async (c) => {
    for (;;) {
      const s = (await c.list()).find((x) => x.ref.id === ref);
      if (!s || s.exited) return true;
      if (Date.now() >= deadline) return false;
      await new Promise((r) => setTimeout(r, EXIT_POLL_MS));
    }
  });
}

function notBackAfterRestart(
  d: AgentsResolved,
  id: string,
  ws: string,
  why: string,
  o: { relaunchTried?: boolean } = {},
): void {
  const rec = readRecord(d.stateDir(), id);
  if (!rec) return;
  const { stoppedAt: _s, ...rest } = rec;
  writeRecord(d.stateDir(), {
    ...rest,
    restartFailed: {
      at: new Date().toISOString(),
      why,
      ...(o.relaunchTried ? { relaunchTried: true } : {}),
    },
  });
  auditConfig(
    {
      verb: "agents",
      detail: `restart ${id} in ${ws}: stopped, not back; marked interrupted`,
      outcome: "refused",
      reason: why,
    },
    d.stateDir(),
  );
  const name = rec.displayName || rec.persona || id;
  try {
    new NotificationStore(d.stateDir()).add({
      kind: "waiting",
      subject: `agent:${id}`,
      scope: `workspace/${ws}`,
      text: `${name} didn't come back after a restart: ${why}`,
      msg: { key: "bell.m.restartFailed", vars: { name, why } },
      link: `/agents?ws=${encodeURIComponent(ws)}`,
    });
  } catch {
    /* empty */
  }
}

function restoreStopped(
  d: AgentsResolved,
  id: string,
  ws: string,
  was: string | undefined,
): void {
  const rec = readRecord(d.stateDir(), id);
  if (!rec || rec.workspace !== ws) return;
  const { stoppedAt: _s, ...rest } = rec;
  writeRecord(d.stateDir(), was ? { ...rest, stoppedAt: was } : rest);
}

function alreadyRestarted(rec: AgentRecord, live: SessionInfo): Resumed {
  return {
    rec,
    info: live,
    warnings: [],
    early: null,
    fresh: false,
    already: { at: live.startedAt, note: alreadyRestartedNote(live.startedAt) },
  };
}

export interface Moved {
  rec: AgentRecord;
  from: string;
  resumed?: Resumed;
}

export async function moveAgent(
  d: AgentsResolved,
  id: string,
  from: string | undefined,
  to: string,
  when: "now" | "after-turn" = "after-turn",
  opts: { pollMs?: number; maxMs?: number } = {},
): Promise<Moved> {
  const where = "agents move";
  const rec = agentRecord(d, id, from);
  if (rec.workspace === to)
    throw usage(`${where}: agent ${rec.id} is already in ${to}`);
  if (isServerScope(to) || isServerScope(rec.workspace))
    throw usage(`${where}: Den's own agents stay in its own scope`);
  if (!d.workspaceExists(to))
    throw refused(`${where}: there is no project "${to}"`, [], 404);
  const live = await withClient(d, async (c) => {
    const s = sessionOf(await c.list(), rec);
    return Boolean(s && !s.exited);
  });
  const moveRecord = (cur: AgentRecord): AgentRecord => {
    const next: AgentRecord = {
      ...cur,
      workspace: to,
      sessionName: sessionName(d.dist, to, cur.id),
      project: to,
    };
    delete next.peerName;
    if (next.repo && !workspaceRepoFolders(d, to).has(next.repo)) {
      delete next.repo;
      delete next.subpath;
    }
    writeRecord(d.stateDir(), next);
    return next;
  };
  if (!live) return { rec: moveRecord(rec), from: rec.workspace };
  const why = personaChangeRefusal(rec);
  if (why)
    throw refused(
      why.replace(
        "change persona",
        "move while it runs; stop it first, then move it",
      ),
      [],
      422,
    );
  let busy = await agentBusy(d, rec);
  if (busy === null && when === "after-turn")
    throw refused(
      `${where}: Den can't tell when agent ${rec.id}'s turn ends; move it now instead (--now)`,
    );
  if (when === "after-turn") {
    const deadline = Date.now() + (opts.maxMs ?? restartWaitOf(d));
    while (busy) {
      if (Date.now() >= deadline)
        throw await stillBusyWhy(
          d,
          agentRecord(d, id, rec.workspace),
          where,
          opts.maxMs ?? restartWaitOf(d),
          "not moved",
        );
      await new Promise((r) => setTimeout(r, opts.pollMs ?? TURN_POLL_MS));
      busy = await agentBusy(d, agentRecord(d, id, rec.workspace));
    }
  }
  return lockAgent(d, rec.id, async () => {
    await notQuarantined(d, rec.runtime, to);
    const stopped = await stopAgent(d, rec.id, rec.workspace);
    if (stopped.stillStopping)
      throw refused(
        `${where}: agent ${rec.id} is still stopping; try again in a moment`,
      );
    moveRecord(agentRecord(d, rec.id, rec.workspace));
    const resumed = await resumeAgent(d, rec.id, to);
    return { rec: resumed.rec, from: rec.workspace, resumed };
  });
}

export interface WorkspaceAgent {
  id: string;
  name?: string;
  running: boolean;
}

export interface WorkspaceAgentsDone {
  stopped: string[];
  moved: { id: string; pending: boolean }[];
}

export async function workspaceAgents(
  d: AgentsResolved,
  ws: string,
): Promise<WorkspaceAgent[]> {
  const recs = listRecords(d.stateDir()).filter((r) => r.workspace === ws);
  if (!recs.length) return [];
  const sessions = await hostSessions(d);
  return recs.map((r) => ({
    id: r.id,
    ...(r.displayName ? { name: r.displayName } : {}),
    running: !isStoppedState(rowState(r, sessionOf(sessions, r))),
  }));
}

export async function disposeWorkspaceAgents(
  d: AgentsResolved,
  ws: string,
  how: "stop" | "move" | undefined,
  to?: string,
): Promise<WorkspaceAgentsDone> {
  const done: WorkspaceAgentsDone = { stopped: [], moved: [] };
  const list = await workspaceAgents(d, ws);
  if (!list.length) return done;
  if (how === undefined) {
    const names = list.map((a) => a.name ?? a.id).join(", ");
    throw new AgentError(
      `project "${ws}" has ${list.length} ${list.length === 1 ? "agent" : "agents"} (${names}): stop them, or move them to another project`,
      { status: 409, code: "has_agents" },
    );
  }
  if (how === "move") {
    if (!to) throw usage("give the project to move its agents to");
    if (to === ws) throw usage(`move its agents to another project, not ${ws}`);
    if (!d.workspaceExists(to))
      throw refused(`there is no project "${to}"`, [], 404);
    for (const a of list) {
      if (!a.running) {
        await moveAgent(d, a.id, ws, to, "now");
        done.moved.push({ id: a.id, pending: false });
      } else {
        void moveAgent(d, a.id, ws, to, "after-turn").catch(async () => {
          try {
            await stopAgent(d, a.id, ws);
            await moveAgent(d, a.id, ws, to, "now");
          } catch {
            /* empty */
          }
        });
        done.moved.push({ id: a.id, pending: true });
      }
    }
    return done;
  }
  for (const a of list)
    if (a.running) {
      await stopAgent(d, a.id, ws);
      done.stopped.push(a.id);
    }
  await removeRecords(
    d,
    listRecords(d.stateDir()).filter((r) => r.workspace === ws),
  );
  return done;
}

function clearPendingPersona(d: AgentsResolved, id: string): void {
  const cur = readRecord(d.stateDir(), id);
  if (!cur?.pendingPersona) return;
  const { pendingPersona: _pp, ...rest } = cur;
  writeRecord(d.stateDir(), rest);
}

export function cancelStalePersonaChanges(d: AgentsResolved): {
  id: string;
  workspace: string;
  from: string;
  to: string;
  by?: string;
}[] {
  const out: ReturnType<typeof cancelStalePersonaChanges> = [];
  for (const rec of listRecords(d.stateDir())) {
    const p = rec.pendingPersona;
    if (!p) continue;
    clearPendingPersona(d, rec.id);
    out.push({
      id: rec.id,
      workspace: rec.workspace,
      from: rec.persona,
      to: p.to,
      ...(p.by ? { by: p.by } : {}),
    });
  }
  return out;
}

async function switchPersona(
  d: AgentsResolved,
  rec: AgentRecord,
  req: PersonaRequest,
  where: string,
): Promise<PersonaChanged> {
  await notQuarantined(d, rec.runtime, rec.workspace);
  const stopped = await stopAgent(d, rec.id, rec.workspace);
  if (stopped.stillStopping)
    throw refused(
      `${where}: agent ${rec.id} is still stopping; try again in a moment`,
    );
  const {
    permission: _p,
    allow: _a,
    overrides: _o,
    pendingPersona: _pp,
    ...base
  } = stopped.rec;
  const keptOverrides = (rec.overrides ?? []).filter(
    (o) => o === "runtime" || o === "model" || o === "version",
  );
  const next: AgentRecord = {
    ...base,
    persona: req.persona,
    ...(req.model !== undefined
      ? { model: req.model, version: req.version ?? "latest" }
      : {}),
    ...(keptOverrides.length || req.model !== undefined
      ? {
          overrides: [
            ...new Set([
              ...keptOverrides,
              ...(req.model !== undefined ? (["model"] as const) : []),
            ]),
          ],
        }
      : {}),
    personaChanges: [
      ...(rec.personaChanges ?? []),
      {
        from: rec.persona,
        to: req.persona,
        at: new Date().toISOString(),
        ...(req.by ? { by: req.by } : {}),
      },
    ],
  };
  writeRecord(d.stateDir(), next);
  const r = await resumeAgent(d, rec.id, rec.workspace);
  return { ...r, from: rec.persona };
}


export async function startFresh(
  d: AgentsResolved,
  id: string,
  ws?: string,
): Promise<Started> {
  const rec = agentRecord(d, id, ws);
  return startAgent(d, {
    workspace: rec.workspace,
    persona: rec.persona,
    runtime: rec.runtime,
    ...keptChoices(rec),
    id: rec.id,
  });
}

function keptChoices(rec: AgentRecord): Partial<StartRequest> {
  return {
    ...(rec.model ? { model: rec.model } : {}),
    ...(rec.version ? { version: rec.version } : {}),
    ...(rec.permission && rec.overrides?.includes("permission")
      ? { permission: rec.permission }
      : {}),
    ...(rec.allow ? { allow: [...rec.allow] } : {}),
  };
}

export function permissionNow(
  d: AgentsResolved,
  rec: AgentRecord,
  persona: Persona,
  rt: Runtime,
): PermissionIntent | undefined {
  if (!rt.permissions) return rec.permission;
  return effectiveMode(d, rec, persona, rt)!.mode;
}

export function ownModeOf(rec: AgentRecord): PermissionIntent | undefined {
  return rec.permission && rec.overrides?.includes("permission")
    ? rec.permission
    : undefined;
}

export function effectiveMode(
  d: AgentsResolved,
  rec: AgentRecord,
  persona: Persona | undefined,
  rt: Runtime,
  opts: { ignoreOwn?: boolean } = {},
): EffectiveMode | undefined {
  if (!rt.permissions) return undefined;
  const own = opts.ignoreOwn ? undefined : ownModeOf(rec);
  if (own) return resolveMode({ own });
  const project = workspacePermissionOf(d, rec.workspace);
  return resolveMode({
    project,
    install: project ? undefined : installPermissionOf(d),
    persona: persona?.permissionMode,
  });
}

export async function modeDrift(
  d: AgentsResolved,
  commandLineOf: CommandLineOf = psCommandLine,
): Promise<
  {
    id: string;
    workspace: string;
    want: PermissionIntent;
    source: ModeSource;
    running?: PermissionIntent;
  }[]
> {
  const c = await d.connectExisting();
  let live: { ref: { id: string }; pid?: number; exited?: unknown }[] = [];
  try {
    live = c ? (await c.list()).filter((x) => !x.exited) : [];
  } finally {
    c?.close();
  }
  if (!live.length) return [];
  const find = personaLookup(d);
  const out: {
    id: string;
    workspace: string;
    want: PermissionIntent;
    source: ModeSource;
    running?: PermissionIntent;
  }[] = [];
  for (const rec of listRecords(d.stateDir())) {
    const session = live.find((x) => x.ref.id === rec.session.id);
    if (!session) continue;
    const rt = getRuntime(rec.runtime);
    const p = find(rec);
    if (!rt?.permissions || !p) continue;
    let want: PermissionIntent | undefined;
    let source: ModeSource = "default";
    try {
      const eff = effectiveMode(d, rec, p, rt);
      want = eff?.mode;
      if (eff) source = eff.source;
    } catch {
      continue;
    }
    const running = session.pid
      ? runningIntent(session.pid, rec.resumeToken, commandLineOf)
      : undefined;
    const ran = running ?? rec.startedIn ?? rec.permission;
    if (want && ran && want !== ran)
      out.push({
        id: rec.id,
        workspace: rec.workspace,
        want,
        source,
        ...(running ? { running } : {}),
      });
  }
  return out;
}

export interface AgentMode {
  want: PermissionIntent;
  source: ModeSource;
  running?: PermissionIntent;
  own?: true;
  followed?: PermissionIntent;
}

export function modeResolver(
  d: AgentsResolved,
  commandLineOf: CommandLineOf = psCommandLine,
): (rec: AgentRecord, pid?: number) => AgentMode | undefined {
  const find = personaLookup(d);
  return (rec, pid) => {
    const rt = getRuntime(rec.runtime);
    const p = find(rec);
    if (!rt?.permissions || !p) return undefined;
    let eff: EffectiveMode | undefined;
    try {
      eff = effectiveMode(d, rec, p, rt);
    } catch {
      return undefined;
    }
    const want = eff?.mode;
    if (!eff || !want) return undefined;
    const running =
      (pid ? runningIntent(pid, rec.resumeToken, commandLineOf) : undefined) ??
      rec.startedIn ??
      rec.permission;
    const own = eff.source === "own";
    let followed: PermissionIntent | undefined;
    if (own)
      try {
        followed = followedPermissionOf(d, rec.workspace);
      } catch {
        followed = undefined;
      }
    return {
      want,
      source: eff.source,
      ...(running ? { running } : {}),
      ...(own ? { own: true as const, ...(followed ? { followed } : {}) } : {}),
    };
  };
}

export interface ModeRestarted {
  agent: string;
  project: string;
  mode: PermissionIntent;
  source: ModeSource;
}

const MODE_SOURCE_WORDS: Record<ModeSource, string> = {
  own: "its own setting",
  project: "its project",
  install: "the Den-wide default",
  persona: "its persona",
  default: "Den's default",
};

export function modeRestartDetail(e: ModeRestarted): string {
  return `restarted ${e.agent} in ${e.project} at idle to take mode ${e.mode}, from ${MODE_SOURCE_WORDS[e.source]}, by Den itself`;
}

export interface ModeCheck {
  tick(): Promise<string[]>;
  pending(): Promise<void>;
}

export function modeCheck(
  d: AgentsResolved,
  opts: {
    pollMs?: number;
    log?: (line: string) => void;
    commandLineOf?: CommandLineOf;
    onRestarted?: (e: ModeRestarted) => void;
  } = {},
): ModeCheck {
  const running = new Map<string, Promise<void>>();
  return {
    async tick() {
      const began: string[] = [];
      for (const m of await modeDrift(d, opts.commandLineOf)) {
        if (running.has(m.id)) continue;
        began.push(m.id);
        const p = restartAgent(d, m.id, m.workspace, "after-turn", {
          pollMs: opts.pollMs,
        })
          .then((done) => {
            if (done.already) return;
            opts.log?.(`agent ${m.id}: restarted after its turn in ${m.want}`);
            opts.onRestarted?.({
              agent: m.id,
              project: m.workspace,
              mode: m.want,
              source: m.source,
            });
          })
          .catch((e: unknown) =>
            opts.log?.(
              `agent ${m.id}: not restarted for its mode: ${(e as Error)?.message ?? e}`,
            ),
          )
          .finally(() => running.delete(m.id));
        running.set(m.id, p);
      }
      return began;
    },
    async pending() {
      await Promise.all([...running.values()]);
    },
  };
}

export interface SkillPackRestarted {
  agent: string;
  project: string;
}

export function skillPackRestartDetail(e: SkillPackRestarted): string {
  return `restarted ${e.agent} in ${e.project} at idle to take its skill packs, by Den itself`;
}

function launchedPackDirs(filesDir: string): string[] | null {
  let deny: unknown;
  try {
    deny = (
      JSON.parse(
        fs.readFileSync(path.join(filesDir, "settings.json"), "utf-8"),
      ) as {
        permissions?: { deny?: unknown };
      }
    ).permissions?.deny;
  } catch {
    return null;
  }
  if (!Array.isArray(deny)) return [];
  const out: string[] = [];
  for (const r of deny) {
    const m = typeof r === "string" ? /^Edit\(\/(\/.+)\/\*\*\)$/.exec(r) : null;
    if (m && m[1]!.split(path.sep).includes(SKILL_PACK_CACHE))
      out.push(path.resolve(m[1]!));
  }
  return out.sort();
}

export async function skillPackDrift(
  d: AgentsResolved,
): Promise<{ id: string; workspace: string }[]> {
  const c = await d.connectExisting();
  let live: { ref: { id: string }; exited?: unknown }[] = [];
  try {
    live = c ? (await c.list()).filter((x) => !x.exited) : [];
  } finally {
    c?.close();
  }
  if (!live.length) return [];
  const find = personaLookup(d);
  const cfg = agentsConfig(d);
  const out: { id: string; workspace: string }[] = [];
  for (const rec of listRecords(d.stateDir())) {
    if (!live.some((x) => x.ref.id === rec.session.id)) continue;
    const had =
      rec.skillPackDirs?.map((x) => path.resolve(x)).sort() ??
      launchedPackDirs(agentFilesDir(d.stateDir(), rec.id));
    const p = find(rec);
    if (!p || !SKILL_PACK_RUNTIMES.includes(rec.runtime)) continue;
    let want: string[];
    try {
      want = (skillPacksFor(d, cfg, p, rec.id, rec.runtime).skillPacks ?? [])
        .map((x) => path.resolve(x.dir))
        .sort();
    } catch {
      continue;
    }
    if (had === null ? !want.length : want.join("\n") !== had.join("\n"))
      out.push({ id: rec.id, workspace: rec.workspace });
  }
  return out;
}

export function skillPackCheck(
  d: AgentsResolved,
  opts: {
    pollMs?: number;
    log?: (line: string) => void;
    onRestarted?: (e: SkillPackRestarted) => void;
  } = {},
): ModeCheck {
  const running = new Map<string, Promise<void>>();
  return {
    async tick() {
      const began: string[] = [];
      for (const m of await skillPackDrift(d)) {
        if (running.has(m.id)) continue;
        began.push(m.id);
        const p = restartAgent(d, m.id, m.workspace, "after-turn", {
          pollMs: opts.pollMs,
        })
          .then((done) => {
            if (done.already) return;
            opts.log?.(
              `agent ${m.id}: restarted after its turn for its skill packs`,
            );
            opts.onRestarted?.({ agent: m.id, project: m.workspace });
          })
          .catch((e: unknown) =>
            opts.log?.(
              `agent ${m.id}: not restarted for its skill packs: ${(e as Error)?.message ?? e}`,
            ),
          )
          .finally(() => running.delete(m.id));
        running.set(m.id, p);
      }
      return began;
    },
    async pending() {
      await Promise.all([...running.values()]);
    },
  };
}


export interface Relaunched extends Started {
  why: string;
  handoff: string;
  reason: RelaunchReason;
}

export interface FromHandoff {
  file?: string;
  reason?: "manual" | "resume_failed";
}

function unbegunRelaunch(
  d: AgentsResolved,
  rec: AgentRecord,
  sessions: SessionInfo[],
): RotationEntry | null {
  const token = rec.resumeToken;
  const entry = rec.rotations?.[rec.rotations.length - 1];
  if (!token || !entry || entry.next !== token) return null;
  const rt = getRuntime(rec.runtime);
  if (!rt?.conversationExists || rt.conversationExists(token, d.env))
    return null;
  const s = liveSessionOf(sessions, rec);
  if (s && !s.exited) return null;
  return entry;
}

function undoUnbegunRelaunch(
  d: AgentsResolved,
  rec: AgentRecord,
  sessions: SessionInfo[],
): boolean {
  const entry = unbegunRelaunch(d, rec, sessions);
  if (!entry) return false;
  const files = agentFilesDir(d.stateDir(), rec.id);
  if (fs.existsSync(handoffFile(files))) return false;
  const st = readRotation(files);
  if (st?.due && (!st.conversation || st.conversation === rec.resumeToken))
    return false;
  const kept = keptHandoffOf(files, entry.conversation);
  if (!kept) return false;
  try {
    fs.renameSync(kept, handoffFile(files));
  } catch {
    return false;
  }
  const due =
    entry.reason === "compactions" || entry.reason === "pr-merged"
      ? entry.reason
      : undefined;
  writeRotation(files, {
    ...(st ?? { compactions: 0, after: 0 }),
    ...(rec.resumeToken ? { conversation: rec.resumeToken } : {}),
    compactions: entry.compactions,
    ...(due ? { due, dueAt: new Date().toISOString() } : {}),
    relaunchWanted: true,
  });
  auditConfig(
    {
      verb: "agents",
      detail: `relaunch ${rec.id} in ${rec.workspace}: its new conversation was never written; its handoff is back and it can relaunch again`,
    },
    d.stateDir(),
  );
  return true;
}

export async function undoUnbegunRelaunches(
  d: AgentsResolved,
): Promise<string[]> {
  let sessions: SessionInfo[];
  try {
    sessions = await hostSessions(d);
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const rec of listRecords(d.stateDir()))
    try {
      if (undoUnbegunRelaunch(d, rec, sessions)) out.push(rec.id);
    } catch {
      /* empty */
    }
  return out;
}

export async function relaunchAgent(
  d: AgentsResolved,
  id: string,
  ws?: string,
  o: { auto?: boolean; fromHandoff?: FromHandoff } = {},
): Promise<Relaunched> {
  return lockAgent(d, id, async () => {
    undoUnbegunRelaunch(d, agentRecord(d, id, ws), await hostSessions(d));
    const rec = agentRecord(d, id, ws);
    syncCatalog(d);
    const rt = runtimeFor(rec.runtime);
    const files = agentFilesDir(d.stateDir(), rec.id);
    const rot = rotationOf(d, rec);
    const fresh = `Start fresh: ${d.cli} agents start -w ${rec.workspace} --persona ${rec.persona} --id ${rec.id}`;
    const resume = `Resume: ${d.cli} agents resume ${rec.id}`;
    const fromLast = `Relaunch from its last handoff: ${d.cli} agents relaunch ${rec.id} --from-handoff`;
    if (!rt.firstPrompt)
      throw refused(
        `${rec.runtime} can't start a conversation from a handoff`,
        [fresh],
      );
    const manual = !rot?.due ? o.fromHandoff : undefined;
    if (!rot?.due && !manual)
      throw refused(`agent ${rec.id} has not rotated: resume it instead`, [
        resume,
        fromLast,
      ]);
    let h: { status: string; text?: string; problems: string[] };
    let source = handoffFile(files);
    if (manual?.file !== undefined) {
      source = path.resolve(manual.file);
      let text: string;
      try {
        text = fs.readFileSync(source, "utf-8");
      } catch {
        throw usage(`agents relaunch: can't read ${source}`, 404);
      }
      const c = checkHandoff(text);
      h = { status: c.ok ? "ok" : "invalid", text, problems: c.problems };
    } else if (manual) {
      const n = newestHandoff(files);
      if (n) source = n.file;
      h = n
        ? { status: "ok", text: n.text, problems: [] }
        : { status: "missing", problems: [] };
    } else h = readHandoff(files);
    if (h.status !== "ok")
      throw new AgentError(
        h.status === "missing"
          ? manual
            ? `agent ${rec.id} has no handoff on file (handoff.md or one kept from a relaunch), so it can't relaunch from one`
            : `agent ${rec.id} has no handoff.md yet, so it can't relaunch from one`
          : `agent ${rec.id}'s ${manual?.file !== undefined ? source : "handoff.md"} is not ready: ${h.problems.join(" ")}`,
        { code: "no_handoff", hints: [fresh, resume] },
      );
    const archive = source === handoffFile(files);
    const s = sessionOf(await hostSessions(d), rec);
    if (s && !s.exited) {
      await notQuarantined(d, rec.runtime, rec.workspace);
      const stopped = await stopAgent(d, rec.id, ws);
      if (stopped.stillStopping)
        throw refused(`agent ${rec.id} is still stopping; try again`);
    }
    const now = new Date().toISOString();
    const reason: RelaunchReason = rot?.due ?? manual?.reason ?? "manual";
    const compactions = rot?.compactions ?? 0;
    const why = reasonText(reason, compactions);
    const entry: RotationEntry = {
      at: now,
      reason,
      compactions,
      ...(rec.resumeToken ? { conversation: rec.resumeToken } : {}),
      ...(o.auto ? { auto: true } : {}),
    };
    let kept = "";
    const before = readRotation(files);
    const undo = (conversation?: string) => {
      if (kept && fs.existsSync(kept) && !fs.existsSync(handoffFile(files)))
        fs.renameSync(kept, handoffFile(files));
      if (before)
        writeRotation(files, {
          ...before,
          ...(rot?.due ? { due: rot.due } : {}),
          ...(conversation ? { conversation } : {}),
        });
    };
    const folder =
      rec.cwd &&
      !rec.outside &&
      !isServerScope(rec.workspace) &&
      fs.statSync(rec.cwd, { throwIfNoEntry: false })?.isDirectory() &&
      inProject(d, rec.workspace, rec.cwd)
        ? rec.cwd
        : undefined;
    const started = await startAgent(
      d,
      {
        workspace: rec.workspace,
        persona: rec.persona,
        runtime: rec.runtime,
        ...keptChoices(rec),
        id: rec.id,
        ...(folder ? { folder } : {}),
      },
      {
        firstPrompt: handoffPrompt(
          h.text!,
          reason,
          compactions,
          manual ? [] : (before?.leftRunning ?? []),
          new Date(),
          personTimeZone(),
        ),
        rotations: [...(rec.rotations ?? []), entry],
        beforeLaunch: () => {
          kept = archive
            ? archiveHandoff(
                files,
                `${now.replace(/[:.]/g, "-")}-${rec.resumeToken ?? "conversation"}`,
              )
            : source;
        },
      },
    ).catch((e: unknown) => {
      if (archive) undo();
      throw e;
    });
    if (started.early && archive) undo(started.rec.resumeToken);
    const token = started.rec.resumeToken;
    const after = readRecord(d.stateDir(), rec.id);
    const last = after?.rotations?.[after.rotations.length - 1];
    if (after && last && token && last.at === now && !started.early) {
      last.next = token;
      writeRecord(d.stateDir(), after);
      started.rec.rotations = after.rotations;
    }
    return { ...started, why, handoff: kept, reason };
  });
}

async function hostSessions(d: AgentsResolved): Promise<SessionInfo[]> {
  const c = await d.connectExisting();
  try {
    return c ? await c.list() : [];
  } finally {
    c?.close();
  }
}

export interface Removed {
  agent: string;
  workspace: string;
}

async function removeRecords(
  d: AgentsResolved,
  recs: AgentRecord[],
): Promise<Removed[]> {
  const c = await d.connectExisting();
  try {
    const sessions = c ? await c.list() : [];
    for (const rec of recs) {
      const s = sessionOf(sessions, rec);
      if (!isStoppedState(rowState(rec, s)))
        throw refused(`agent ${rec.id} is running: stop it first`, [
          `${d.cli} agents stop ${rec.id}`,
        ]);
    }
    const out: Removed[] = [];
    for (const rec of recs) {
      const s = sessionOf(sessions, rec);
      revokeAgentTokens(d.stateDir(), rec.id);
      if (c && s?.exited) await c.forget(s.ref.id).catch(() => undefined);
      removeSessionTmp(rec.sessionTmp, d.sessionTmpBase);
      d.forgetSandbox(rec.id);
      const moved = removeRecord(d.stateDir(), rec.id);
      await d
        .hubAgentUnbind(rec.id)
        .catch((e) => noteHubUnbindFailed(d.stateDir(), rec.id, e));
      if (moved) out.push({ agent: rec.id, workspace: rec.workspace });
    }
    purgeRemoved(d.stateDir());
    return out;
  } finally {
    c?.close();
  }
}

export async function removeAgent(
  d: AgentsResolved,
  id: string,
  ws?: string,
): Promise<Removed[]> {
  return removeRecords(d, [agentRecord(d, id, ws)]);
}

export async function removeStopped(
  d: AgentsResolved,
  workspaces: readonly string[],
): Promise<Removed[]> {
  const sessions = await hostSessions(d);
  const recs = listRecords(d.stateDir()).filter(
    (r) =>
      workspaces.includes(r.workspace) &&
      isStoppedState(rowState(r, sessionOf(sessions, r))),
  );
  return removeRecords(d, recs);
}

export function restoreAgents(
  d: AgentsResolved,
  ids: readonly string[],
): string[] {
  return ids.filter((id) => restoreRecord(d.stateDir(), id));
}

export async function pruneStopped(
  d: AgentsResolved,
  days: number,
  now = Date.now(),
): Promise<string[]> {
  if (!(days > 0)) return [];
  const sessions = await hostSessions(d);
  const cutoff = now - days * 86_400_000;
  const old = listRecords(d.stateDir()).filter((r) => {
    const st = rowState(r, sessionOf(sessions, r));
    if (st === "interrupted" || !isStoppedState(st)) return false;
    const at = Date.parse(r.stoppedAt ?? r.endedAt ?? r.startedAt);
    return Number.isFinite(at) && at < cutoff;
  });
  for (const r of old) {
    revokeAgentTokens(d.stateDir(), r.id);
    removeSessionTmp(r.sessionTmp, d.sessionTmpBase);
    d.forgetSandbox(r.id);
    removeRecord(d.stateDir(), r.id);
    await d
      .hubAgentUnbind(r.id)
      .catch((e) => noteHubUnbindFailed(d.stateDir(), r.id, e));
  }
  purgeRemoved(d.stateDir(), 0, now);
  return old.map((r) => r.id);
}

export interface RestartFound {
  interrupted: string[];
  resumed: string[];
  failed: { agent: string; why: string }[];
  withoutHub: string[];
  kept: string[];
}

async function waitUntil(
  ok: () => Promise<boolean>,
  ms: number,
  pollMs = 5000,
): Promise<boolean> {
  const until = Date.now() + ms;
  for (;;) {
    if (await ok().catch(() => false)) return true;
    if (Date.now() >= until) return false;
    await new Promise((r) =>
      setTimeout(r, Math.min(pollMs, Math.max(0, until - Date.now()))),
    );
  }
}

export async function markInterrupted(
  d: AgentsResolved,
  opts: {
    autoResume?: boolean;
    restoreAll?: boolean;
    hubUp?: () => Promise<boolean>;
    hubWaitMs?: number;
    hubPollMs?: number;
    queue?: RestartQueue;
  } = {},
): Promise<RestartFound> {
  const sessions = await hostSessions(d);
  const found: RestartFound = {
    interrupted: [],
    resumed: [],
    failed: [],
    withoutHub: [],
    kept: [],
  };
  const now = new Date().toISOString();
  const marked: AgentRecord[] = [];
  for (const rec of listRecords(d.stateDir())) {
    const st = rowState(rec, sessionOf(sessions, rec));
    if (st === "running") found.kept.push(rec.id);
    if (rec.interruptedAt) continue;
    if (st !== "interrupted") continue;
    const next = { ...rec, interruptedAt: now };
    writeRecord(d.stateDir(), next);
    marked.push(next);
    found.interrupted.push(rec.id);
    await new Promise<void>((r) => setImmediate(r));
  }
  if (opts.autoResume === false || !marked.length) return found;
  const find = personaLookup(d);
  const due = marked.filter((rec) => {
    const p = find(rec);
    const wants = opts.restoreAll
      ? rec.resumeOnRestart !== false
      : !!p && resumesOnRestart(rec, p);
    return wants && !resumeRefusal(rec);
  });
  if (!due.length) return found;
  const hubAnswered = opts.hubUp
    ? await waitUntil(opts.hubUp, opts.hubWaitMs ?? 120_000, opts.hubPollMs)
    : true;
  const bring = (rec: AgentRecord) =>
    rotationOf(d, rec)?.ready
      ? relaunchAgent(d, rec.id)
      : resumeAgent(d, rec.id);
  const note = (rec: AgentRecord, r: { early?: unknown }) => {
    if (r.early) found.failed.push({ agent: rec.id, why: "exited at once" });
    else {
      found.resumed.push(rec.id);
      if (!hubAnswered) found.withoutHub.push(rec.id);
    }
  };
  const failed = (rec: AgentRecord, e: unknown) =>
    found.failed.push({ agent: rec.id, why: (e as Error).message });
  if (opts.queue) {
    const activity = readActivity(d.stateDir());
    const q = opts.queue;
    await Promise.all(
      due.map((rec) =>
        q
          .add({
            id: rec.id,
            why: "resume",
            working: activity[rec.id]?.working === true,
            run: () => bring(rec),
          })
          .then(
            (r) => note(rec, r as { early?: unknown }),
            (e) => failed(rec, e),
          ),
      ),
    );
    return found;
  }
  for (const rec of due) {
    try {
      note(rec, await bring(rec));
    } catch (e) {
      failed(rec, e);
    }
  }
  return found;
}

export async function runningAgentIds(d: AgentsResolved): Promise<string[]> {
  const sessions = await hostSessions(d);
  return listRecords(d.stateDir())
    .filter((rec) => rowState(rec, liveSessionOf(sessions, rec)) === "running")
    .map((rec) => rec.id);
}

export function agentsOfSessions(
  d: AgentsResolved,
  sessions: readonly SessionInfo[],
): string[] {
  const live = sessions.filter((s) => !s.exited);
  return listRecords(d.stateDir())
    .filter((rec) =>
      live.some(
        (s) => s.ref.id === rec.session.id || s.name === rec.sessionName,
      ),
    )
    .map((rec) => rec.id);
}

export async function endedAfterHostRestart(
  d: AgentsResolved,
  ids: readonly string[],
): Promise<{ agent: string; why: string }[]> {
  const c = await d.connectExisting();
  if (!c) return [];
  try {
    const sessions = await c.list();
    const out: { agent: string; why: string }[] = [];
    for (const id of ids) {
      const rec = readRecord(d.stateDir(), id);
      if (!rec) continue;
      const s = sessionOf(sessions, rec);
      const st = rowState(rec, s);
      if (!isStoppedState(st) || st === "stopped") continue;
      let last = "";
      if (s)
        try {
          const lines = plainLines(
            (await c.scrollback(s.ref.id, 16 * 1024)).toString("utf-8"),
          );
          last = lines.length ? redactSecrets(lines[lines.length - 1]) : "";
        } catch {
          /* empty */
        }
      out.push({
        agent: id,
        why: `${st} after its resume${last ? `: ${last}` : ""}`,
      });
    }
    return out;
  } finally {
    c.close();
  }
}

export function noteNotBackAfterHostRestart(
  d: AgentsResolved,
  id: string,
  why: string,
): void {
  const rec = readRecord(d.stateDir(), id);
  if (!rec) return;
  const now = new Date().toISOString();
  const said = `the terminal host restarted; ${why}`;
  writeRecord(d.stateDir(), {
    ...rec,
    restartFailed: { at: now, why: said },
    interruptedAt: rec.interruptedAt ?? now,
  });
  const name = rec.displayName || rec.persona || id;
  try {
    new NotificationStore(d.stateDir()).add({
      kind: "waiting",
      subject: `agent:${id}`,
      scope: `workspace/${rec.workspace}`,
      text: `${name} didn't come back after a restart: ${said}`,
      msg: { key: "bell.m.restartFailed", vars: { name, why: said } },
      link: `/agents?ws=${encodeURIComponent(rec.workspace)}`,
    });
  } catch {
    /* empty */
  }
}

export async function busyAgentIds(
  d: AgentsResolved,
  ids: readonly string[],
): Promise<string[]> {
  return (await busyAgentHolds(d, ids)).map((h) => h.agent);
}

export async function busyAgentHolds(
  d: AgentsResolved,
  ids: readonly string[],
): Promise<{ agent: string; job?: { minutes: number } }[]> {
  const out: { agent: string; job?: { minutes: number } }[] = [];
  for (const id of ids) {
    const rec = readRecord(d.stateDir(), id);
    if (!rec) continue;
    const st = await inputState(d, rec, new Set(), 3000, {
      promptCheck: false,
    });
    if (st === "busy") {
      out.push({ agent: id });
      continue;
    }
    if (st !== "idle") continue;
    const job = await agentJob(d, rec).catch(() => null);
    if (job) out.push({ agent: id, job: { minutes: job.minutes } });
  }
  return out;
}

export async function resumeAfterHostRestart(
  d: AgentsResolved,
  id: string,
  note: string | null = null,
  send: typeof sendFirstInstruction = sendFirstInstruction,
): Promise<void> {
  const rec = readRecord(d.stateDir(), id);
  if (!rec) throw new Error(`no agent "${id}"`);
  const rotated = Boolean(rotationOf(d, rec)?.ready);
  const r = rotated
    ? await relaunchAgent(d, rec.id)
    : await resumeAgent(d, rec.id);
  if (r.early) {
    const code =
      r.early.exitCode === undefined ? "" : ` (exit ${r.early.exitCode})`;
    const last = r.early.tail[r.early.tail.length - 1];
    throw new Error(`exited at once${code}${last ? `: ${last}` : ""}`);
  }
  if (note && !rotated)
    void send(d, r.info.ref.id, r.rec.runtime, note).catch(() => false);
}

export async function resumeInterrupted(
  d: AgentsResolved,
  workspaces?: readonly string[],
): Promise<{
  resumed: Resumed[];
  failed: { agent: string; why: string }[];
}> {
  const sessions = await hostSessions(d);
  const recs = listRecords(d.stateDir()).filter(
    (r) =>
      (!workspaces || workspaces.includes(r.workspace)) &&
      rowState(r, sessionOf(sessions, r)) === "interrupted",
  );
  const resumed: Resumed[] = [];
  const failed: { agent: string; why: string }[] = [];
  for (const rec of recs) {
    const rot = rotationOf(d, rec);
    const why =
      resumeRefusal(rec) ?? (rot?.ready ? rotatedRefusal(rec, rot) : null);
    if (why) {
      failed.push({ agent: rec.id, why });
      continue;
    }
    try {
      const r = await resumeAgent(d, rec.id);
      if (r.early) failed.push({ agent: rec.id, why: "exited at once" });
      else resumed.push(r);
    } catch (e) {
      failed.push({ agent: rec.id, why: (e as Error).message });
    }
  }
  return { resumed, failed };
}


export const MAX_INSTRUCTION = 8000;

export function checkInstruction(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== "string") throw usage("instruction must be a string");
  const t = v.replace(/\r\n?/g, "\n").trim();
  if (!t) return null;
  if (t.length > MAX_INSTRUCTION)
    throw usage(`instruction must be at most ${MAX_INSTRUCTION} characters`);
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(t))
    throw usage("instruction can't have control characters");
  return t;
}

export const READY_QUIET_MS = 800;
export const READY_MAX_MS = 30_000;
const READY_POLL_MS = 150;
const PASTE_ON = "\x1b[?2004h";
const PASTE_OFF = "\x1b[?2004l";

export function instructionBytes(
  text: string,
  said: string,
  softNewline: string,
): { body: string; enter: string } {
  const paste = said.lastIndexOf(PASTE_ON) > said.lastIndexOf(PASTE_OFF);
  return {
    body: paste
      ? `\x1b[200~${text}\x1b[201~`
      : text.split("\n").join(softNewline),
    enter: "\r",
  };
}

export function personDialogOnScreen(runtime: string, screen: string): boolean {
  const rt = getRuntime(runtime);
  return (
    promptOnScreen(screen, rt?.permissionPrompt) ||
    promptOnScreen(screen, rt?.trustPrompt)
  );
}

export function agentScreenCheck(runtime: string, screen: string): TypingCheck {
  return typingCheck(screen, getRuntime(runtime));
}

const notAtPrompt = new Set<string>();

export function heldNotAtPrompt(id: string): boolean {
  return notAtPrompt.has(id);
}

const draftHeld = new Set<string>();

export function heldForDraft(id: string): boolean {
  return draftHeld.has(id);
}

export function draftWaiting(id: string): number {
  return draftHeld.has(id) ? (typingQueued.get(id) ?? 0) : 0;
}

export async function sendFirstInstruction(
  d: AgentsResolved,
  sessionId: string,
  runtime: string,
  text: string,
  o: {
    quietMs?: number;
    maxMs?: number;
    onDialog?: () => void;
    onNotAtPrompt?: () => void;
    held?: () => boolean;
  } = {},
): Promise<boolean> {
  const quiet = o.quietMs ?? READY_QUIET_MS;
  const max = o.maxMs ?? READY_MAX_MS;
  let c: HostClient | null = null;
  try {
    c = await d.connectExisting();
    if (!c) return false;
    const deadline = Date.now() + max;
    let last = "";
    let changedAt = Date.now();
    let said = "";
    let check: TypingCheck = "not_at_prompt";
    for (;;) {
      const s = (await c.list()).find((x) => x.ref.id === sessionId);
      if (!s || s.exited) return false;
      said = (await c.scrollback(sessionId, 256 * 1024)).toString("utf-8");
      if (said !== last) {
        last = said;
        changedAt = Date.now();
      } else if (said && Date.now() - changedAt >= quiet) {
        check = agentScreenCheck(runtime, said);
        if (check !== "not_at_prompt") break;
      }
      if (Date.now() >= deadline) {
        check = agentScreenCheck(runtime, said);
        break;
      }
      await new Promise((r) => setTimeout(r, READY_POLL_MS));
    }
    if (check === "dialog") {
      o.onDialog?.();
      return false;
    }
    if (check !== "ok") {
      o.onNotAtPrompt?.();
      return false;
    }
    if (o.held?.()) return false;
    const soft = softNewlineSeq(getRuntime(runtime)?.catalog);
    const b = instructionBytes(text, said, soft);
    c.write(sessionId, Buffer.from(b.body, "utf-8"));
    await new Promise((r) => setTimeout(r, 120));
    c.write(sessionId, Buffer.from(b.enter, "utf-8"));
    await c.list();
    return true;
  } catch {
    return false;
  } finally {
    c?.close();
  }
}

export async function agentInputState(
  d: AgentsResolved,
  id: string,
  waiting: ReadonlySet<string> = new Set(),
  quietMs = 3000,
): Promise<"missing" | "stopped" | "busy" | "idle"> {
  const rec = readRecord(d.stateDir(), id);
  if (!rec || isServerScope(rec.workspace)) return "missing";
  return inputState(d, rec, waiting, quietMs);
}

export async function agentDialogKind(
  d: AgentsResolved,
  id: string,
): Promise<"trust" | "permission" | null> {
  const rec = readRecord(d.stateDir(), id);
  if (!rec || rec.stoppedAt) return null;
  try {
    const c = await d.connectExisting();
    if (!c) return null;
    try {
      const s = sessionOf(await c.list(), rec);
      if (!s || s.exited) return null;
      const out = (await c.scrollback(s.ref.id, 16 * 1024)).toString("utf-8");
      const rt = getRuntime(rec.runtime);
      if (promptOnScreen(out, rt?.trustPrompt)) return "trust";
      if (promptOnScreen(out, rt?.permissionPrompt)) return "permission";
      return null;
    } finally {
      c.close();
    }
  } catch {
    return null;
  }
}

export async function agentScreenShowsDialog(
  d: AgentsResolved,
  id: string,
): Promise<boolean> {
  const rec = readRecord(d.stateDir(), id);
  if (!rec || rec.stoppedAt) return false;
  try {
    const c = await d.connectExisting();
    if (!c) return false;
    try {
      const s = sessionOf(await c.list(), rec);
      if (!s || s.exited) return false;
      const out = (await c.scrollback(s.ref.id, 64 * 1024)).toString("utf-8");
      return agentScreenCheck(rec.runtime, out) === "dialog";
    } finally {
      c.close();
    }
  } catch {
    return false;
  }
}

export async function serverAgentInputState(
  d: AgentsResolved,
  quietMs = 3000,
): Promise<"missing" | "stopped" | "busy" | "idle"> {
  const rec = readRecord(d.stateDir(), SERVER_AGENT_ID);
  if (!rec || !isServerScope(rec.workspace)) return "missing";
  return inputState(d, rec, new Set(), quietMs);
}

export async function serverAgentDialogOpen(
  d: AgentsResolved,
): Promise<boolean> {
  const rec = readRecord(d.stateDir(), SERVER_AGENT_ID);
  if (!rec) return false;
  try {
    const c = await d.connectExisting();
    if (!c) return false;
    try {
      const s = sessionOf(await c.list(), rec);
      if (!s || s.exited) return false;
      const out = (await c.scrollback(s.ref.id, 16 * 1024)).toString("utf-8");
      return personDialogOnScreen(rec.runtime, out);
    } finally {
      c.close();
    }
  } catch {
    return true;
  }
}

async function inputState(
  d: AgentsResolved,
  rec: AgentRecord,
  waiting: ReadonlySet<string>,
  quietMs: number,
  o: { promptCheck?: boolean } = {},
): Promise<"missing" | "stopped" | "busy" | "idle"> {
  const id = rec.id;
  try {
    if (rec.stoppedAt) return "stopped";
    const c = await d.connectExisting();
    if (!c) return "stopped";
    let live = false;
    let screen: TypingCheck = "not_at_prompt";
    let out = "";
    let sid = rec.session.id;
    let readAt = 0;
    try {
      const s = sessionOf(await c.list(), rec);
      live = Boolean(s && !s.exited);
      if (s) sid = s.ref.id;
      if (live && s) {
        readAt = Date.now();
        out = (await c.scrollback(s.ref.id, 64 * 1024)).toString("utf-8");
        screen = agentScreenCheck(rec.runtime, out);
      }
    } finally {
      c.close();
    }
    if (o.promptCheck !== false) notAtPrompt.delete(id);
    if (!live) {
      clearDraft(sid);
      draftHeld.delete(id);
      return "stopped";
    }
    if (o.promptCheck !== false) {
      if (draftPending(sid) && inputLineEmpty(out, getRuntime(rec.runtime)))
        clearDraftSeenEmpty(sid, readAt);
      if (draftPending(sid)) {
        draftHeld.add(id);
        return "busy";
      }
      draftHeld.delete(id);
    }
    if (screen === "dialog") return "busy";
    if (waiting.has(id)) return "busy";
    const busy = await agentTurnBusy(d, rec);
    if (busy === true) return "busy";
    if (busy === null && !(await outputQuiet(d, rec.session.id, quietMs)))
      return "busy";
    if (screen !== "ok" && o.promptCheck !== false) {
      notAtPrompt.add(id);
      return "busy";
    }
    return "idle";
  } catch {
    return "busy";
  }
}

async function outputQuiet(
  d: AgentsResolved,
  sessionId: string,
  ms: number,
): Promise<boolean> {
  const c = await d.connectExisting();
  if (!c) return false;
  try {
    const a = (await c.scrollback(sessionId, 64 * 1024)).toString("utf-8");
    await new Promise((r) => setTimeout(r, ms));
    const b = (await c.scrollback(sessionId, 64 * 1024)).toString("utf-8");
    return a.length > 0 && a === b;
  } catch {
    return false;
  } finally {
    c.close();
  }
}


export const TRUST_WAITING = "Waiting: trust this folder?";
export const TRUST_DECLINED =
  "Didn't start: this folder isn't trusted. Resume and choose Yes.";

export interface TrustEvent {
  kind: "waiting" | "answered" | "declined";
  agent: string;
  workspace: string;
}

const trustLooked = new Set<string>();

export async function trustTick(d: AgentsResolved): Promise<TrustEvent[]> {
  const out: TrustEvent[] = [];
  let c: HostClient | null = null;
  try {
    c = await d.connectExisting();
    if (!c) return out;
    const sessions = await c.list();
    const store = () => new NotificationStore(d.stateDir());
    const patch = (id: string, f: (r: AgentRecord) => AgentRecord): void => {
      const cur = readRecord(d.stateDir(), id);
      if (cur) writeRecord(d.stateDir(), f(cur));
    };
    const unask = (r: AgentRecord): AgentRecord => {
      const { trustAsked: _a, ...rest } = r;
      return rest;
    };
    const subjectOf = (id: string) => `agent:${id}`;
    const dropItem = (id: string, key: string) => {
      try {
        store().remove(
          (n) => n.subject === subjectOf(id) && n.msg?.key === key && !n.read,
        );
      } catch {
        /* empty */
      }
    };
    for (const rec of listRecords(d.stateDir())) {
      if (isServerScope(rec.workspace)) continue;
      const rt = getRuntime(rec.runtime);
      const tp = rt?.trustPrompt;
      if (!tp) continue;
      const s = sessionOf(sessions, rec);
      const name = rec.displayName || rec.persona || rec.id;
      const who = { agent: rec.id, workspace: rec.workspace };
      const link = agentPagePath(rec.workspace, rec.id);
      try {
        if (s && !s.exited) {
          const written =
            rt.conversationExists && rec.resumeToken
              ? rt.conversationExists(rec.resumeToken, d.env)
              : false;
          if (written && !rec.trustAsked) continue;
          const screen = (await c.scrollback(s.ref.id, 16 * 1024)).toString(
            "utf-8",
          );
          const on = trustPromptIn(screen, tp);
          if (on && !rec.trustAsked) {
            patch(rec.id, (r) => ({
              ...r,
              trustAsked: new Date().toISOString(),
            }));
            try {
              store().add({
                kind: "waiting",
                subject: subjectOf(rec.id),
                scope: `workspace/${rec.workspace}`,
                text: `${name}: ${TRUST_WAITING}`,
                msg: { key: "bell.m.trust", vars: { name } },
                link,
              });
            } catch {
              /* empty */
            }
            out.push({ kind: "waiting", ...who });
          } else if (!on && rec.trustAsked) {
            patch(rec.id, unask);
            dropItem(rec.id, "bell.m.trust");
            out.push({ kind: "answered", ...who });
          }
          continue;
        }
        if (rec.trustDeclined || rec.stoppedAt) {
          if (rec.trustAsked) {
            patch(rec.id, unask);
            dropItem(rec.id, "bell.m.trust");
          }
          continue;
        }
        let declined = Boolean(rec.trustAsked);
        if (!declined && s && !trustLooked.has(s.ref.id)) {
          trustLooked.add(s.ref.id);
          const written =
            rt.conversationExists && rec.resumeToken
              ? rt.conversationExists(rec.resumeToken, d.env)
              : true;
          if (!written && s.exitCode !== 0) {
            const said = plainTerminalText(
              (await c.scrollback(s.ref.id, 64 * 1024)).toString("utf-8"),
            );
            declined = new RegExp(tp.match.source, tp.match.flags).test(said);
          }
        }
        if (!declined) continue;
        patch(rec.id, (r) => ({
          ...unask(r),
          trustDeclined: new Date().toISOString(),
        }));
        dropItem(rec.id, "bell.m.trust");
        try {
          store().add({
            kind: "waiting",
            subject: subjectOf(rec.id),
            scope: `workspace/${rec.workspace}`,
            text: `${name}: ${TRUST_DECLINED}`,
            msg: { key: "bell.m.trustDeclined", vars: { name } },
            link,
          });
        } catch {
          /* empty */
        }
        out.push({ kind: "declined", ...who });
      } catch {
        /* empty */
      }
    }
  } catch {
    /* empty */
  } finally {
    c?.close();
  }
  return out;
}

export async function serverAgentTrustPrompt(
  d: AgentsResolved,
): Promise<{ folder: string; sessionId: string; accept: string } | null> {
  const rec = readRecord(d.stateDir(), SERVER_AGENT_ID);
  if (!rec || !isServerScope(rec.workspace) || rec.stoppedAt) return null;
  const tp = getRuntime(rec.runtime)?.trustPrompt;
  if (!tp) return null;
  const c = await d.connectExisting();
  if (!c) return null;
  try {
    const s = sessionOf(await c.list(), rec);
    if (!s || s.exited) return null;
    const out = (await c.scrollback(s.ref.id, 16 * 1024)).toString("utf-8");
    return trustPromptIn(out, tp)
      ? { folder: rec.cwd, sessionId: s.ref.id, accept: tp.accept }
      : null;
  } catch {
    return null;
  } finally {
    c.close();
  }
}

export async function answerServerAgentTrust(
  d: AgentsResolved,
): Promise<boolean> {
  const p = await serverAgentTrustPrompt(d);
  if (!p) return false;
  const rec = readRecord(d.stateDir(), SERVER_AGENT_ID);
  const tp = rec ? getRuntime(rec.runtime)?.trustPrompt : undefined;
  if (!tp) return false;
  const c = await d.connectExisting();
  if (!c) return false;
  const screen = async () =>
    (await c.scrollback(p.sessionId, 16 * 1024)).toString("utf-8");
  const settleMs = () => new Promise((r) => setTimeout(r, TRUST_KEY_WAIT_MS));
  try {
    for (let i = 0; i < TRUST_MAX_MOVES; i++) {
      const key = trustAnswerKey(await screen(), tp);
      if (key === null) return false;
      if (key === "down") {
        c.write(p.sessionId, Buffer.from(tp.down!, "utf-8"));
        await settleMs();
        continue;
      }
      c.write(p.sessionId, Buffer.from(tp.accept, "utf-8"));
      await settleMs();
      return !trustPromptIn(await screen(), tp);
    }
    return false;
  } catch {
    return false;
  } finally {
    c.close();
  }
}

const TRUST_KEY_WAIT_MS = 250;
const TRUST_MAX_MOVES = 4;

export function typeIntoAgent(
  d: AgentsResolved,
  id: string,
  text: string,
  opts?: { onDraft?: "wait" | "refuse" },
): Promise<boolean>;
export function typeIntoAgent(
  d: AgentsResolved,
  id: string,
  text: string,
  opts: { ready: () => Promise<boolean>; onDraft?: "wait" | "refuse" },
): Promise<boolean | "not-ready">;
export async function typeIntoAgent(
  d: AgentsResolved,
  id: string,
  text: string,
  opts?: { ready?: () => Promise<boolean>; onDraft?: "wait" | "refuse" },
): Promise<boolean | "not-ready"> {
  const before = typing.get(id) ?? Promise.resolve();
  typingQueued.set(id, (typingQueued.get(id) ?? 0) + 1);
  const mine = before.then(async (): Promise<boolean | "not-ready"> => {
    for (;;) {
      if (opts?.ready && !(await opts.ready())) return "not-ready";
      const rec = readRecord(d.stateDir(), id);
      if (!rec) return false;
      const sid = rec.session.id;
      if (draftPending(sid)) {
        draftHeld.add(id);
        if (opts?.onDraft === "refuse") return false;
        if (!(await draftCleared(d, rec))) return false;
        continue;
      }
      let heldByDraft = false;
      const sent = await sendFirstInstruction(d, sid, rec.runtime, text, {
        quietMs: 1500,
        maxMs: 10_000,
        held: () => (heldByDraft = draftPending(sid)),
      });
      if (!heldByDraft) {
        if (sent) draftHeld.delete(id);
        return sent;
      }
      draftHeld.add(id);
      if (opts?.onDraft === "refuse") return false;
    }
  });
  const done = mine.then(
    () => undefined,
    () => undefined,
  );
  typing.set(id, done);
  void done.then(() => {
    const n = (typingQueued.get(id) ?? 1) - 1;
    if (n > 0) typingQueued.set(id, n);
    else typingQueued.delete(id);
    if (typing.get(id) === done) typing.delete(id);
  });
  return mine;
}
const typing = new Map<string, Promise<void>>();
const typingQueued = new Map<string, number>();

const DRAFT_LOOK_MS = 500;
const DRAFT_LOOK_SLOW_MS = 2000;

async function draftCleared(
  d: AgentsResolved,
  rec: AgentRecord,
): Promise<boolean> {
  const sid = rec.session.id;
  const began = Date.now();
  for (;;) {
    if (!draftPending(sid)) return true;
    try {
      const c = await d.connectExisting();
      if (!c) return (clearDraft(sid), false);
      try {
        const s = (await c.list()).find((x) => x.ref.id === sid);
        if (!s || s.exited) return (clearDraft(sid), false);
        const readAt = Date.now();
        const out = (await c.scrollback(sid, 64 * 1024)).toString("utf-8");
        if (
          inputLineEmpty(out, getRuntime(rec.runtime)) &&
          clearDraftSeenEmpty(sid, readAt)
        )
          return true;
      } finally {
        c.close();
      }
    } catch {
      /* empty */
    }
    const wait =
      Date.now() - began > 60_000 ? DRAFT_LOOK_SLOW_MS : DRAFT_LOOK_MS;
    await new Promise((r) => setTimeout(r, wait));
  }
}

export interface PlainStarted {
  info: SessionInfo;
}

export async function startPlainSession(
  d: AgentsResolved,
  ws: string,
  opts: { cwd?: string; replaces?: string; operator?: boolean } = {},
): Promise<PlainStarted> {
  checkWorkspaceName("sessions start", ws);
  if (!d.workspaceExists(ws))
    throw usage(`project "${ws}" does not exist`, 404);
  if (opts.cwd !== undefined) {
    if (!path.isAbsolute(opts.cwd))
      throw usage(`cwd must be an absolute path: ${opts.cwd}`);
    if (!fs.statSync(opts.cwd, { throwIfNoEntry: false })?.isDirectory())
      throw usage(`cwd ${opts.cwd} is not a folder`);
  }
  const dir = opts.cwd ?? d.workspaceDir(ws);
  if (!fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory())
    throw refused(`project ${ws}'s directory ${dir} does not exist`);
  ptyOrRefuse(d);
  const sh = d.env.SHELL;
  let shell = "/bin/sh";
  if (sh && path.isAbsolute(sh))
    try {
      fs.accessSync(sh, fs.constants.X_OK);
      shell = sh;
    } catch {
      /* empty */
    }
  const { plainSessionEnv } = await import("./sessions-command.js");
  return withClient(d, async (c) => {
    const names = new Set((await c.list()).map((s) => s.name));
    let n = 1;
    let name = sessionName(d.dist, ws, "shell");
    while (names.has(name)) name = sessionName(d.dist, ws, `shell-${++n}`);
    const info = await c
      .start(
        {
          name,
          cwd: dir,
          argv: opts.operator ? operatorStubArgv() : [shell, "-l"],
          env: opts.operator ? operatorStubEnv() : plainSessionEnv(d.env),
          cols: 80,
          rows: 24,
        },
        { limit: d.maxSessions(), pool: "sessions" },
      )
      .catch((e: unknown) => {
        if (e instanceof HostError && e.code === "cap")
          throw new AgentError(e.message, {
            status: 429,
            code: "cap",
            hints: ["Stop a session first, or raise sessions.max_concurrent."],
          });
        throw e;
      });
    if (opts.replaces) {
      const old = (await c.list()).find((s) => s.ref.id === opts.replaces);
      const agents = listRecords(d.stateDir());
      if (
        old?.exited &&
        old.name.startsWith(`${d.dist}-${ws}:`) &&
        !agents.some((r) => r.session.id === old.ref.id)
      )
        await c.forget(old.ref.id).catch(() => {});
    }
    return { info };
  });
}


export const ROTATION_TICK_MS = 15_000;
export const ROTATION_ASK_GAP_MS = 120_000;
export const ROTATION_MAX_ASKS = 2;

export type RotationEvent =
  | { kind: "asked"; agent: string; workspace: string; asked: number }
  | { kind: "waiting"; agent: string; workspace: string; running: number }
  | { kind: "fell-back"; agent: string; workspace: string }
  | {
      kind: "relaunched";
      agent: string;
      workspace: string;
      why: string;
      old?: string;
    }
  | { kind: "failed"; agent: string; workspace: string; why: string };

export async function rotationTick(
  d: AgentsResolved,
  now: Date = new Date(),
  o: { askGapMs?: number; send?: typeof sendFirstInstruction } = {},
): Promise<RotationEvent[]> {
  const events: RotationEvent[] = [];
  let sessions: SessionInfo[];
  try {
    sessions = await hostSessions(d);
  } catch {
    return events;
  }
  const policyOf = policyResolver(d);
  const gap = o.askGapMs ?? ROTATION_ASK_GAP_MS;
  const send = o.send ?? sendFirstInstruction;
  for (const rec of listRecords(d.stateDir())) {
    const who = { agent: rec.id, workspace: rec.workspace };
    try {
      const s = rec.session ? sessionOf(sessions, rec) : undefined;
      const pol = policyOf(rec);
      if (!pol) continue;
      if (!s || s.exited) {
        const failed = rec.restartFailed;
        if (!failed || failed.relaunchTried || rec.stoppedAt || rec.endedAt)
          continue;
        const rot = rotationOf(d, rec);
        if (!rot?.ready || (rot.onDue !== "auto" && !rot.relaunchWanted))
          continue;
        let r: Relaunched;
        try {
          r = await relaunchAgent(d, rec.id, rec.workspace, {
            ...(rot.onDue === "auto" ? { auto: true } : {}),
          });
        } catch (e) {
          notBackAfterRestart(
            d,
            rec.id,
            rec.workspace,
            `relaunch from its handoff failed: ${(e as Error).message}`,
            { relaunchTried: true },
          );
          throw e;
        }
        events.push({
          kind: "relaunched",
          ...who,
          why: r.why,
          ...(rec.resumeToken ? { old: rec.resumeToken } : {}),
        });
        continue;
      }
      const files = agentFilesDir(d.stateDir(), rec.id);
      const st = readRotation(files);
      if (!st) continue;
      if (
        st.conversation &&
        rec.resumeToken &&
        st.conversation !== rec.resumeToken
      )
        continue;
      syncAfter(files, pol.afterCompactions);
      const rot = rotationInfo(d.stateDir(), rec, pol);
      if (!rot?.due) continue;
      const wanted = rot.relaunchWanted === true;
      if (!wanted && (pol.onDue !== "auto" || rot.fellBack)) continue;
      if ((await agentTurnBusy(d, rec, s)) !== false) continue;
      const left = await leftRunningOf(d, rec, s);
      let mustAsk = false;
      if (!left.length) clearWaiting(files);
      else {
        const was = readRotation(files)?.waitingSince;
        const since = noteWaiting(files, now, left.length);
        if (now.getTime() - since < rotationWaitOf(d)) {
          if (!was)
            events.push({ kind: "waiting", ...who, running: left.length });
          continue;
        }
        mustAsk = noteLeftRunning(files, left);
      }
      if (readHandoff(files).status === "ok") {
        const r = await relaunchAgent(d, rec.id, rec.workspace, {
          auto: true,
        });
        events.push({
          kind: "relaunched",
          ...who,
          why: r.why,
          ...(rec.resumeToken ? { old: rec.resumeToken } : {}),
        });
        continue;
      }
      if (!mustAsk) {
        const last = st.askedAt ? Date.parse(st.askedAt) : 0;
        if (now.getTime() - last < gap) continue;
        if (wanted) continue;
        if ((st.asked ?? 0) >= ROTATION_MAX_ASKS) {
          noteFellBack(files);
          events.push({ kind: "fell-back", ...who });
          continue;
        }
      }
      const text = rotationInstruction(files, rot.due, rot.compactions);
      if (
        await send(d, s.ref.id, rec.runtime, text, {
          quietMs: 500,
          maxMs: 5000,
        })
      ) {
        const n = noteAsked(files, now, wanted);
        if (mustAsk) noteLeftAsked(files);
        events.push({ kind: "asked", ...who, asked: n?.asked ?? 1 });
      }
    } catch (e) {
      events.push({ kind: "failed", ...who, why: (e as Error).message });
    }
  }
  return events;
}

export function setAgentResumeOnRestart(
  d: AgentsResolved,
  id: string,
  ws: string | undefined,
  value: boolean | null,
): AgentRecord {
  const rec = agentRecord(d, id, ws);
  const next = { ...rec };
  if (value === null) delete next.resumeOnRestart;
  else next.resumeOnRestart = value;
  writeRecord(d.stateDir(), next);
  return next;
}

export function keepAgentConversation(
  d: AgentsResolved,
  id: string,
  ws?: string,
  o: { never?: boolean } = {},
): AgentRecord {
  const rec = agentRecord(d, id, ws);
  if (!keepConversation(agentFilesDir(d.stateDir(), rec.id)))
    throw refused(`agent ${rec.id} has no rotation to reset`);
  if (o.never)
    setRotateValue(d.stateDir(), "agent", rec.id, "after_compactions", "never");
  return rec;
}

export async function askForHandoff(
  d: AgentsResolved,
  id: string,
  ws?: string,
  send: typeof sendFirstInstruction = sendFirstInstruction,
  o: { relaunch?: boolean } = {},
): Promise<AgentRecord & { resumed?: boolean }> {
  const rec = agentRecord(d, id, ws);
  const s = sessionOf(await hostSessions(d), rec);
  if (!s || s.exited) {
    const files = agentFilesDir(d.stateDir(), rec.id);
    if (!o.relaunch)
      throw refused(
        `agent ${rec.id} is not running: resume it to write its handoff`,
        [`Resume: ${d.cli} agents resume ${rec.id}`],
      );
    const r = await resumeAgent(d, rec.id, ws);
    noteAsked(files, new Date(), true);
    return { ...r.rec, resumed: true };
  }
  if ((await agentTurnBusy(d, rec)) === true)
    throw refused(`agent ${rec.id} is mid-turn: ask again when its turn ends`);
  const rot = rotationOf(d, rec);
  const files = agentFilesDir(d.stateDir(), rec.id);
  const text = rotationInstruction(
    files,
    rot?.due ?? "compactions",
    rot?.compactions ?? readRotation(files)?.compactions ?? 0,
  );
  if (
    !(await send(d, s.ref.id, rec.runtime, text, { quietMs: 500, maxMs: 5000 }))
  )
    throw refused(`agent ${rec.id}'s session did not take the prompt`);
  noteAsked(files, new Date(), o.relaunch === true);
  return rec;
}

export async function resumeOrRelaunch(
  d: AgentsResolved,
  id: string,
  ws?: string,
): Promise<
  { kind: "resumed"; s: Resumed } | { kind: "relaunched"; s: Relaunched }
> {
  undoUnbegunRelaunch(d, agentRecord(d, id, ws), await hostSessions(d));
  const rec = agentRecord(d, id, ws);
  const rot = rotationOf(d, rec);
  if (rot?.ready && (rot.onDue === "auto" || rot.relaunchWanted))
    return {
      kind: "relaunched",
      s: await relaunchAgent(d, id, ws, {
        ...(rot.onDue === "auto" ? { auto: true } : {}),
      }),
    };
  return { kind: "resumed", s: await resumeAgent(d, id, ws) };
}

export type ExitEvent = {
  agent: string;
  workspace: string;
  code: number;
} & (
  | { kind: "recorded" }
  | { kind: "resumed" | "relaunched" }
  | { kind: "left"; why: string }
);

const EXIT_SEEN_MS = 5_000;

const exitFirstSeen = new Map<string, number>();

export function exitSeenAt(s: SessionInfo, now: Date): number {
  const t = s.exitedAt ? Date.parse(s.exitedAt) : NaN;
  if (Number.isFinite(t)) return t;
  const seen = exitFirstSeen.get(s.ref.id);
  if (seen !== undefined) return seen;
  exitFirstSeen.set(s.ref.id, now.getTime());
  return now.getTime();
}

function unaskedExitWindowOf(d: AgentsResolved): number {
  try {
    return d.agentsConfig().unaskedExitWindowMs;
  } catch {
    return UNASKED_EXIT_WINDOW_MINUTES_DEFAULT * 60_000;
  }
}

export async function exitTick(
  d: AgentsResolved,
  now: Date = new Date(),
): Promise<ExitEvent[]> {
  const out: ExitEvent[] = [];
  let sessions: SessionInfo[];
  try {
    sessions = await hostSessions(d);
  } catch {
    return out;
  }
  const byId = new Map(sessions.map((x) => [x.ref.id, x]));
  const windowMs = unaskedExitWindowOf(d);
  for (const rec of listRecords(d.stateDir())) {
    const s = rec.session ? byId.get(rec.session.id) : undefined;
    if (!s?.exited || s.exitCode === undefined) continue;
    if (rec.stoppedAt || rec.restartFailed) continue;
    if (rec.unaskedExit?.session === s.ref.id) continue;
    if (now.getTime() - exitSeenAt(s, now) < EXIT_SEEN_MS) continue;
    const e = await lockAgent(d, rec.id, () =>
      unaskedExit(d, s, now, windowMs),
    );
    if (e) out.push(e);
  }
  return out;
}

async function unaskedExit(
  d: AgentsResolved,
  s: SessionInfo,
  now: Date,
  windowMs: number,
): Promise<ExitEvent | undefined> {
  {
    const rec = listRecords(d.stateDir()).find(
      (r) => r.session?.id === s.ref.id,
    );
    if (!rec || rec.stoppedAt || rec.restartFailed) return undefined;
    if (rec.unaskedExit?.session === s.ref.id) return undefined;
    const code = s.exitCode ?? 0;
    const who = { agent: rec.id, workspace: rec.workspace, code };
    const prev = rec.unaskedExit;
    const at = now.toISOString();
    writeRecord(d.stateDir(), {
      ...rec,
      unaskedExit: { at, session: s.ref.id, code },
    });
    auditConfig(
      {
        verb: "agents",
        detail: `agent ${rec.id} in ${rec.workspace} ended without Den asking (exit ${code})`,
        ...(code === 0 ? {} : { outcome: "refused" as const }),
        ...(code === 0 ? {} : { reason: `exit ${code}` }),
      },
      d.stateDir(),
    );
    if (code === 0) {
      return { kind: "recorded", ...who };
    }
    const name = rec.displayName || rec.persona || rec.id;
    const tell = (kind: "waiting" | "finished", why: string) => {
      try {
        new NotificationStore(d.stateDir()).add({
          kind,
          subject: `agent:${rec.id}`,
          scope: `workspace/${rec.workspace}`,
          text: `${name} ended without Den asking (exit ${code}): ${why}`,
          msg: { key: "bell.m.unaskedExit", vars: { name, code, why } },
          link: `/agents?ws=${encodeURIComponent(rec.workspace)}`,
        });
      } catch {
        /* empty */
      }
    };
    const recent =
      prev !== undefined && now.getTime() - Date.parse(prev.at) < windowMs;
    if (windowMs <= 0 || recent) {
      const why = recent
        ? "it ended again soon after Den brought it back, so it is left down"
        : "bringing it back is off";
      tell("waiting", why);
      return { kind: "left", ...who, why };
    }
    try {
      const r = await resumeOrRelaunch(d, rec.id, rec.workspace);
      const back = agentRecord(d, rec.id, rec.workspace);
      writeRecord(d.stateDir(), {
        ...back,
        unaskedExit: { at, session: s.ref.id, code, back: true },
      });
      tell(
        "finished",
        r.kind === "relaunched"
          ? "Den relaunched it from its handoff"
          : "Den resumed it",
      );
      return { kind: r.kind, ...who };
    } catch (e) {
      const why = `Den couldn't bring it back: ${(e as Error).message}`;
      tell("waiting", why);
      return { kind: "left", ...who, why };
    }
  }
}

export interface RotationChoices {
  agents: { id: string; name: string; workspace?: string; state: string }[];
  personas: { id: string; name: string; category: string }[];
  workspaces: { id: string; name: string }[];
  services: { id: string; name: string; workspace: string }[];
}

export async function rotationChoices(
  d: AgentsResolved,
  workspaces: string[],
): Promise<RotationChoices> {
  let sessions: SessionInfo[] = [];
  try {
    const c = await d.connectExisting();
    try {
      sessions = c ? await c.list() : [];
    } finally {
      c?.close();
    }
  } catch {
    sessions = [];
  }
  const records = listRecords(d.stateDir());
  const agents = agentRows(sessions, records, d.stateDir())
    .filter((r) => r.agent)
    .map((r) => ({
      id: r.agent,
      name: r.displayName || r.sessionTitle || r.agent,
      ...(r.workspace ? { workspace: r.workspace } : {}),
      state: r.state,
    }));
  let personaList: RotationChoices["personas"] = [];
  try {
    personaList = listPersonas(d).map((p) => ({
      id: p.id,
      name: p.displayName ? `${p.displayName} (${p.id})` : p.id,
      category: p.category,
    }));
  } catch {
    personaList = [];
  }
  const services: RotationChoices["services"] = [];
  for (const ws of workspaces)
    try {
      for (const sv of d.workspaceServices(ws))
        if (!services.some((x) => x.id === sv.address))
          services.push({ id: sv.address, name: sv.address, workspace: ws });
    } catch {
      /* empty */
    }
  return {
    agents,
    personas: personaList,
    workspaces: workspaces.map((w) => ({ id: w, name: w })),
    services,
  };
}

export function rotationSettings(
  d: AgentsResolved,
  agent?: string,
  ws?: string,
): {
  defaults: typeof ROTATE_DEFAULTS;
  org: OrgRotate;
  install: RotateValues;
  overrides: NonNullable<RotateFile["overrides"]>;
  effective?: RotationPolicy & { agent: string };
} {
  const f = readRotateFile(d.stateDir());
  let org: OrgRotate = {};
  try {
    org = d.agentsConfig().rotateOrg ?? {};
  } catch {
    org = {};
  }
  let effective: (RotationPolicy & { agent: string }) | undefined;
  if (agent) {
    const rec = agentRecord(d, agent, ws);
    const pol = policyResolver(d)(rec);
    if (pol) effective = { agent: rec.id, ...pol };
  }
  return {
    defaults: ROTATE_DEFAULTS,
    org,
    install: f.install ?? {},
    overrides: f.overrides ?? {},
    ...(effective ? { effective } : {}),
  };
}

export function setRotationSetting(
  d: AgentsResolved,
  body: Record<string, unknown>,
): { file: RotateFile } {
  const scope = body.scope;
  if (
    scope !== "install" &&
    !(OVERRIDE_SCOPES as readonly unknown[]).includes(scope)
  )
    throw usage(
      `scope: one of install, ${OVERRIDE_SCOPES.join(", ")} (got ${JSON.stringify(scope)})`,
    );
  const target = body.target;
  if (scope !== "install") {
    const ok =
      typeof target === "string" &&
      (scope === "persona-workspace"
        ? /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}@[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(
            target,
          )
        : scope === "service"
          ? /^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/.test(target)
          : /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(target));
    if (!ok)
      throw usage(
        scope === "persona-workspace"
          ? "target: <persona>@<project>"
          : `target: the ${String(scope)} it is for`,
      );
  } else if (target !== undefined && target !== null)
    throw usage("target: install takes none");
  if (typeof body.key !== "string") throw usage("key is required");
  try {
    return {
      file: setRotateValue(
        d.stateDir(),
        scope as OverrideScope | "install",
        scope === "install" ? undefined : (target as string),
        body.key,
        body.value === null ? undefined : body.value,
      ),
    };
  } catch (e) {
    throw usage((e as Error).message);
  }
}
