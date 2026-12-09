
import { agentSwitches } from "./agents/agent-switches.js";
import {
  checkCoachConfig,
  type CoachSettings,
  userCoach,
} from "../coach/settings.js";
import { checkEnvHoldConfig, type EnvHoldSettings } from "./agents/env-hold.js";
import { HELPER_DEFAULTS, type HelperSettings } from "./agents/helpers.js";
import { uploadsBlock, type UploadSettings } from "./agents/uploads.js";
import { filesBlock, type FileSettings } from "./agents/file-deny.js";
import { subagentsBlock, type SubagentSettings } from "./agents/subagents.js";
import { checkIntent, type PermissionIntent } from "./agents/permissions.js";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as yaml from "yaml";
import type { Environment, ReleaseSourceConfig } from "./types/index.js";
import { getDistRoot } from "./paths.js";
import { writeUserFile } from "./setting-changes.js";
import type { SecretsConfig } from "../secrets/stores/index.js";
import type { OrgConfig } from "../projects/org.js";
import { validateOrgSources, type WorkOrgsConfig } from "../projects/org-sources.js";
import { ConfigError, isConfigError } from "./config-error.js";
import { validateCatalog, type CatalogEntry } from "./agents/catalog.js";
import type { Guardrails } from "./agents/guardrails.js";
import { DEFAULT_ROTATE, type RotateSettings } from "./agents/rotation.js";
import { checkRotateValue, type OrgRotate } from "./agents/rotate-settings.js";
import {
  checkCategoriesConfig,
  checkRolesConfig,
  DEN_CATEGORIES,
  type Category,
  type RolesConfig,
} from "./agents/roles.js";
import type { TestAccountsConfig } from "../sign-in/auth/test-accounts.js";
import { gitSigningBlock, type AgentGitBlock } from "./agents/git-signing.js";
import {
  LOCK_WAIT_MINUTES_DEFAULT,
  TURN_READ_MAX_BYTES,
} from "./agents/limit-defaults.js";

import { product } from "./product.js";
import { auditConfig, type ConfigAuditRow } from "../logs-audit/config-audit.js";
import { statSettled } from "./stat-settled.js";
import {
  maintainerOf,
  resolveRole,
  type RoleWhy,
} from "../updates/maintainer.js";
import { readWebOwner } from "../sign-in/web-owner.js";
const ROOT = getDistRoot();
const DEN_CONFIG_PATH = path.join(ROOT, product().configFile);
const USER_CONFIG_PATH = path.join(ROOT, "config", "local", "user.yml");

export interface GraphConfig {
  aliases?: Record<string, string[]>;
  infra?: { repo: string; signals?: string[] };
  sdk_orgs?: string[];
  npm_scopes?: string[];
  edges?: Record<string, "hard" | "soft" | "ignore">;
}

export interface ApplicationConfig {
  title?: string;
  description?: string;
  owner?: string;
  repos?: string[];
}

export interface ReleaseRepo {
  name: string;
  workflow: string;
  wave: number;
  ref?: string;
  enabled?: boolean;
  gh?: string;
  sources?: Partial<Record<string, ReleaseSourceConfig>>;
  profile?: string;
  targets?: Record<string, ReleaseTarget>;
}

export interface ReleaseTarget {
  environment?: string | string[];
  workflow?: string | string[];
  branch?: string;
  inputs?: Record<string, string>;
}

export interface ResolvedReleaseTarget {
  environments: string[];
  workflows: string[];
  branch: string;
  inputs: Record<string, string>;
}

const asList = (v: string | string[] | undefined): string[] =>
  v === undefined ? [] : Array.isArray(v) ? v : [v];

export function resolveReleaseTarget(
  repo: ReleaseRepo,
  env: string,
  cfg: Pick<ReleaseConfig, "profiles">,
): ResolvedReleaseTarget {
  const fromProfile = repo.profile
    ? cfg.profiles?.[repo.profile]?.[env]
    : undefined;
  const t: ReleaseTarget = { ...fromProfile, ...repo.targets?.[env] };
  const environments = asList(t.environment);
  const workflows = asList(t.workflow);
  return {
    environments: environments.length ? environments : [env],
    workflows: workflows.length ? workflows : [repo.workflow],
    branch: t.branch ?? repo.ref ?? "main",
    inputs:
      t.inputs ??
      (fromProfile || repo.targets?.[env] ? {} : { environment: env }),
  };
}

export interface ReleaseConfig {
  deploy: boolean;
  org?: string;
  environments: string[];
  staggerSeconds: number;
  pollSeconds: number;
  repos: ReleaseRepo[];
  profiles?: Record<string, Record<string, ReleaseTarget>>;
}

export interface DenConfig {
  skill_packs?: unknown;
  install_mode?: unknown;
  secrets?: SecretsConfig;
  environments: Environment[];
  production_envs?: string[];
  repos_root?: string;
  github_org?: string;
  maintainer?: unknown;
  hub_editions?: unknown;
  orgs?: WorkOrgsConfig;
  graph?: GraphConfig;
  org?: OrgConfig;
  applications?: Record<string, ApplicationConfig>;
  release?: ReleaseConfig;
  service_env?: Record<string, string>;
  env_health_urls?: Record<string, string>;
  security?: SecurityConfig;
  mcp?: McpConfig;
  server_agent?: ServerAgentConfig;
  verify?: unknown;
  agents?: AgentsConfig;
  sessions?: SessionsConfig;
  web?: WebConfig;
  test_accounts?: TestAccountsConfig;
  defaults?: {
    workspace?: WorkspaceBlueprint & {
      entry?: string;
    };
    workspaces?: Record<string, WorkspaceBlueprint & { focus?: boolean }>;
  };
}

export interface WorkspaceBlueprint {
  branch?: string;
  repos?: string[];
  autostart_off?: string[];
}

export interface UserConfig {
  skill_packs?: unknown;
  server_agent?: {
    self_update?: unknown;
    self_update_from?: string;
    role?: unknown;
    pin_commit?: unknown;
  };
  approvals?: unknown;
  setting_baselines?: unknown;
  install_mode?: unknown;
  mcp?: { actions?: unknown };
  held_writes?: { wait_minutes?: unknown };
  health_poll?: { visible_seconds?: unknown; hidden_seconds?: unknown };
  git_reads?: { at_once?: unknown };
  services?: { restore_on_boot?: unknown; restore_wait_seconds?: unknown };
  secrets?: SecretsConfig;
  local_dev?: boolean;
  cli_tabs?: boolean;
  log_window_lines?: number;
  ui?: {
    restart_wait_seconds?: number;
    request_memory_seconds?: number;
    console_check_seconds?: number;
  };
  requests?: {
    keep_minutes?: number;
    max_entries?: number;
    max_answer_kb?: number;
  };
  notifications?: {
    lock_exit_wait_seconds?: number;
    lock_no_pid_seconds?: number;
    lock_live_seconds?: number;
  };
  editor?: string;
  terminal?: string;
  editor_overrides?: Record<string, string>;
  editor_open?: string;
  embed?: Record<string, unknown>;
  release?: Partial<ReleaseConfig>;
  graph?: {
    direction?: string;
    group?: string;
    density?: string;
    panelWidth?: number;
  };
  appearance?: { theme?: string; mode?: string };
  language?: string;
  time_zone?: string;
  shell?: {
    pins?: (string | { item: string; project?: string | null })[];
    collapsed?: boolean;
    hidden?: string[];
    order?: string[];
    projectOrder?: string[];
  };
  view?: { scope?: string };
  agents_list?: {
    host_timeout_seconds?: unknown;
    refresh_timeout_seconds?: unknown;
  };
  server_log?: {
    max_mb?: unknown;
    slow_request_ms?: unknown;
    event_loop_lag_ms?: unknown;
  };
  reports?: {
    screenshot_keep_days?: unknown;
    screenshot_max_mb?: unknown;
    hub_screenshot_max_mb?: unknown;
    hub_timeout_seconds?: unknown;
  };
  process_lookup?: {
    first_seconds?: unknown;
    retry_seconds?: unknown;
  };
  agent_hooks?: {
    timeout_seconds?: unknown;
    retries?: unknown;
    backoff_seconds?: unknown;
  };
  agent_context?: {
    compaction_loop_count?: unknown;
    compaction_loop_minutes?: unknown;
    pause_after_loop?: unknown;
    instruction_share_percent?: unknown;
    context_tokens?: unknown;
  };
  panes?: {
    reconnect_seconds?: unknown;
    reconnect_max_seconds?: unknown;
    reconnect_max_failures?: unknown;
    reconnect_window_seconds?: unknown;
    connect_timeout_seconds?: unknown;
  };
  feedback?: {
    enabled?: unknown;
    max_per_hour?: unknown;
    capture_seconds?: unknown;
    my_reports_max?: unknown;
    visibility_cache_hours?: unknown;
    visibility_timeout_seconds?: unknown;
    visibility_retry_seconds?: unknown;
  };
  sessions?: Partial<Record<(typeof SESSIONS_SETTINGS_KEYS)[number], unknown>>;
  agents?: {
    runtimes?: Record<string, { bin?: unknown } | null>;
    sandbox?: unknown;
    os_login?: unknown;
    git?: unknown;
    coach?: { judge?: { enabled?: unknown } | null } | null;
    runtime_catalog?: unknown;
    remove_stopped_after?: unknown;
    restore_on_boot?: unknown;
    keep_running_after_logout?: unknown;
    default_mode?: unknown;
    mode_check_seconds?: unknown;
    trust_check_seconds?: unknown;
    restore_hub_wait_seconds?: unknown;
    resume?: {
      batch?: unknown;
      gap_seconds?: unknown;
      load_ceiling?: unknown;
      max_wait_seconds?: unknown;
    };
    shell_path_timeout_seconds?: unknown;
    draft_hold_max_minutes?: unknown;
    issue_writes?: unknown;
    env_hold?: unknown;
    env_allow?: unknown;
    env_allow_agents?: unknown;
    env_guard?: unknown;
    env_hold_existing?: unknown;
    issue_writes_per_hour?: unknown;
    issue_writes_visibility_minutes?: unknown;
    issue_writes_public?: unknown;
    layout?: unknown;
    helpers_shown?: unknown;
    order?: unknown;
  };
  web?: Record<string, unknown>;
}

const ALL_ENVIRONMENTS: Environment[] = [
  "local",
  "dev",
  "sandbox",
  "staging",
  "beta",
  "prod",
  "production",
];

export function builtinEnvironments(): Environment[] {
  return [...ALL_ENVIRONMENTS];
}

const DEFAULT_CONFIG: DenConfig = {
  environments: ALL_ENVIRONMENTS,
};

export function userConfigPath(): string {
  return USER_CONFIG_PATH;
}

export function configuredRuntimeBin(
  id: string,
  read: () => UserConfig = readUserConfig,
): unknown {
  try {
    const rts = read().agents?.runtimes;
    if (!rts || typeof rts !== "object") return undefined;
    const block = (rts as Record<string, unknown>)[id];
    if (block === undefined || block === null) return undefined;
    if (typeof block !== "object" || Array.isArray(block))
      return {
        why: `agents.runtimes.${id} must be a mapping ({ bin: <absolute path> })`,
      };
    return (block as { bin?: unknown }).bin;
  } catch {
    return undefined;
  }
}

export function configuredRuntimeCatalog(
  taken: readonly string[],
  read: () => UserConfig = readUserConfig,
): CatalogEntry[] {
  return validateCatalog(
    read().agents?.runtime_catalog,
    `agents.runtime_catalog (${path.basename(USER_CONFIG_PATH)})`,
    taken,
  );
}

export const REMOVE_STOPPED_AFTER: Readonly<Record<string, number>> = {
  never: 0,
  "1d": 1,
  "7d": 7,
};

export function configuredRemoveStoppedAfter(
  read: () => UserConfig = readUserConfig,
): number {
  const v = read().agents?.remove_stopped_after;
  if (v === undefined || v === null) return 0;
  if (typeof v === "string" && Object.hasOwn(REMOVE_STOPPED_AFTER, v))
    return REMOVE_STOPPED_AFTER[v];
  throw new Error(
    `agents.remove_stopped_after (${path.basename(USER_CONFIG_PATH)}): must be never, 1d or 7d (got ${JSON.stringify(v)})`,
  );
}

export function agentsRestoreOnBoot(
  read: () => UserConfig = readUserConfig,
): boolean {
  const v = read().agents?.restore_on_boot;
  if (v === undefined || v === null) return true;
  if (typeof v === "boolean") return v;
  throw new Error(
    `agents.restore_on_boot must be true or false (user.yml; got ${JSON.stringify(v)})`,
  );
}

export function uiRestartWaitSeconds(
  read: () => UserConfig = readUserConfig,
): number {
  try {
    const v = Number(read().ui?.restart_wait_seconds);
    return Number.isFinite(v) && v > 0 ? v : 90;
  } catch {
    return 90;
  }
}

export function uiConsoleCheckSeconds(
  read: () => UserConfig = readUserConfig,
): number {
  try {
    const v = Number(read().ui?.console_check_seconds);
    return Number.isFinite(v) && v > 0 ? v : 30;
  } catch {
    return 30;
  }
}

export function agentsKeepRunningAfterLogout(
  read: () => UserConfig = readUserConfig,
): boolean | undefined {
  const v = read().agents?.keep_running_after_logout;
  if (v === undefined || v === null) return undefined;
  if (typeof v === "boolean") return v;
  throw new Error(
    `agents.keep_running_after_logout must be true or false (user.yml; got ${JSON.stringify(v)})`,
  );
}

export function agentsDefaultMode(
  read: () => UserConfig = readUserConfig,
): PermissionIntent | undefined {
  const v = read().agents?.default_mode;
  if (v === undefined || v === null) return undefined;
  return checkIntent(v, "agents.default_mode (user.yml)");
}

export function testGrantSeconds(
  read: () => UserConfig = readUserConfig,
): number {
  let v: unknown;
  try {
    const w = read().web as Record<string, unknown> | undefined;
    v = w && typeof w === "object" ? w.test_grant_seconds : undefined;
  } catch {
    return 30;
  }
  return typeof v === "number" && Number.isFinite(v) && v >= 1
    ? Math.min(Math.floor(v), 120)
    : 30;
}

export function webUrlCheckSeconds(
  read: () => UserConfig = readUserConfig,
): number {
  let v: unknown;
  try {
    const w = read().web as Record<string, unknown> | undefined;
    v = w && typeof w === "object" ? w.url_check_seconds : undefined;
  } catch {
    return 10;
  }
  return typeof v === "number" && Number.isFinite(v) && v >= 1 ? v : 10;
}

function panesNumber(
  read: () => UserConfig,
  key: keyof NonNullable<UserConfig["panes"]>,
  dflt: number,
  min: number,
): number {
  const v = read().panes?.[key];
  if (v === undefined || v === null) return dflt;
  if (typeof v === "number" && Number.isFinite(v) && v >= min) return v;
  throw new Error(
    `panes.${String(key)} must be a number, at least ${min} (user.yml; got ${JSON.stringify(v)})`,
  );
}

export function agentsListWaits(read: () => UserConfig = readUserConfig): {
  host_timeout_seconds: number;
  refresh_timeout_seconds: number;
} {
  const b = read().agents_list ?? {};
  const one = (
    k: "host_timeout_seconds" | "refresh_timeout_seconds",
    d: number,
  ) => {
    const v = b[k];
    if (v === undefined || v === null) return d;
    if (typeof v === "number" && Number.isFinite(v) && v >= 1 && v <= 600)
      return v;
    throw new Error(
      `agents_list.${k} must be a number from 1 to 600 (user.yml; got ${JSON.stringify(v)})`,
    );
  };
  return {
    host_timeout_seconds: one("host_timeout_seconds", 10),
    refresh_timeout_seconds: one("refresh_timeout_seconds", 15),
  };
}

export function panesReconnect(read: () => UserConfig = readUserConfig): {
  seconds: number;
  max_seconds: number;
  max_failures: number;
  window_seconds: number;
  connect_timeout_seconds: number;
} {
  return {
    seconds: panesNumber(read, "reconnect_seconds", 1, 0.1),
    max_seconds: panesNumber(read, "reconnect_max_seconds", 30, 0.1),
    max_failures: panesNumber(read, "reconnect_max_failures", 10, 1),
    window_seconds: panesNumber(read, "reconnect_window_seconds", 300, 1),
    connect_timeout_seconds: panesNumber(
      read,
      "connect_timeout_seconds",
      10,
      1,
    ),
  };
}

export function agentsModeCheckSeconds(
  read: () => UserConfig = readUserConfig,
): number {
  const v = read().agents?.mode_check_seconds;
  if (v === undefined || v === null) return 30;
  if (typeof v === "number" && Number.isFinite(v) && v >= 5) return v;
  throw new Error(
    `agents.mode_check_seconds must be a number, at least 5 (user.yml; got ${JSON.stringify(v)})`,
  );
}

export function agentsTrustCheckSeconds(
  read: () => UserConfig = readUserConfig,
): number {
  const v = read().agents?.trust_check_seconds;
  if (v === undefined || v === null) return 5;
  if (typeof v === "number" && Number.isFinite(v) && v >= 1) return v;
  throw new Error(
    `agents.trust_check_seconds must be a number, at least 1 (user.yml; got ${JSON.stringify(v)})`,
  );
}

export const HELD_WAIT_MINUTES = {
  default: 1440,
  min: 10,
  max: 10080,
} as const;

export function heldWriteWaitMinutes(
  read: () => UserConfig = readUserConfig,
): number {
  let v: unknown;
  try {
    v = read().held_writes?.wait_minutes;
  } catch {
    return HELD_WAIT_MINUTES.default;
  }
  return typeof v === "number" &&
    Number.isInteger(v) &&
    v >= HELD_WAIT_MINUTES.min &&
    v <= HELD_WAIT_MINUTES.max
    ? v
    : HELD_WAIT_MINUTES.default;
}

export function heldWaitText(minutes: number): string {
  const n = (k: number, one: string) => `${k} ${one}${k === 1 ? "" : "s"}`;
  if (minutes >= 2880 && minutes % 1440 === 0) return n(minutes / 1440, "day");
  if (minutes >= 60 && minutes % 60 === 0) return n(minutes / 60, "hour");
  return n(minutes, "minute");
}

export const SHELL_PATH_TIMEOUT = { default: 10, min: 1, max: 120 } as const;

export function agentsShellPathTimeoutSeconds(
  read: () => UserConfig = readUserConfig,
): number {
  const v = read().agents?.shell_path_timeout_seconds;
  if (v === undefined || v === null) return SHELL_PATH_TIMEOUT.default;
  if (
    typeof v === "number" &&
    Number.isFinite(v) &&
    v >= SHELL_PATH_TIMEOUT.min &&
    v <= SHELL_PATH_TIMEOUT.max
  )
    return v;
  throw new Error(
    `agents.shell_path_timeout_seconds must be a number from ${SHELL_PATH_TIMEOUT.min} to ${SHELL_PATH_TIMEOUT.max} (user.yml; got ${JSON.stringify(v)})`,
  );
}

export function shellPathTimeoutMs(
  read: () => UserConfig = readUserConfig,
): number {
  try {
    return agentsShellPathTimeoutSeconds(read) * 1000;
  } catch {
    return SHELL_PATH_TIMEOUT.default * 1000;
  }
}

export const AGENTS_RESUME_LIMITS = {
  batch: { min: 0, max: 1000, int: true },
  gap_seconds: { min: 0, max: 3600, int: false },
  load_ceiling: { min: 0, max: 10000, int: false },
  max_wait_seconds: { min: 0, max: 86400, int: false },
} as const;

export interface AgentsResume {
  batch: number;
  gapSeconds: number;
  loadCeiling: number;
  maxWaitSeconds: number;
}

export function agentsResume(
  read: () => UserConfig = readUserConfig,
  cores: number = os.cpus().length || 1,
): AgentsResume {
  const r = read().agents?.resume;
  const o = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
  const num = (key: string, dflt: number, whole: boolean): number => {
    const v = o[key];
    if (v === undefined || v === null) return dflt;
    if (
      typeof v === "number" &&
      Number.isFinite(v) &&
      v >= 0 &&
      (!whole || Number.isInteger(v))
    )
      return v;
    throw new Error(
      `agents.resume.${key} must be ${whole ? "a whole number" : "a number"}, at least 0 (user.yml; got ${JSON.stringify(v)})`,
    );
  };
  return {
    batch: num("batch", 4, true),
    gapSeconds: num("gap_seconds", 30, false),
    loadCeiling: num("load_ceiling", Math.max(1, cores) * 2, false),
    maxWaitSeconds: num("max_wait_seconds", 600, false),
  };
}

export function agentsRestoreHubWaitSeconds(
  read: () => UserConfig = readUserConfig,
): number {
  const v = read().agents?.restore_hub_wait_seconds;
  if (v === undefined || v === null) return 120;
  if (typeof v === "number" && Number.isFinite(v) && v >= 0) return v;
  throw new Error(
    `agents.restore_hub_wait_seconds must be a number, at least 0 (user.yml; got ${JSON.stringify(v)})`,
  );
}

export function setUserRuntimeBin(id: string, bin: string | null): void {
  const cfg = readUserConfig();
  const agents = { ...(cfg.agents ?? {}) };
  const runtimes = { ...(agents.runtimes ?? {}) };
  if (bin === null) delete runtimes[id];
  else runtimes[id] = { ...(runtimes[id] ?? {}), bin };
  if (Object.keys(runtimes).length) agents.runtimes = runtimes;
  else delete agents.runtimes;
  const next: UserConfig = { ...cfg };
  if (Object.keys(agents).length) next.agents = agents;
  else delete next.agents;
  writeUserConfig(next);
}

export function setUserEnvHoldExisting(): void {
  const cfg = readUserConfig();
  writeUserConfig({
    ...cfg,
    agents: { ...(cfg.agents ?? {}), env_hold_existing: true },
  });
}

export function addUserEnvAllow(names: readonly string[]): void {
  const cfg = readUserConfig();
  const was = Array.isArray(cfg.agents?.env_allow)
    ? (cfg.agents!.env_allow as unknown[]).filter(
        (n): n is string => typeof n === "string",
      )
    : [];
  writeUserConfig({
    ...cfg,
    agents: {
      ...(cfg.agents ?? {}),
      env_allow: [...new Set([...was, ...names])].sort(),
    },
  });
}

export function setUserSandboxOn(): void {
  const cfg = readUserConfig();
  writeUserConfig({
    ...cfg,
    agents: { ...(cfg.agents ?? {}), sandbox: "on" },
  } as UserConfig);
}

export function osUserSetting(userAgents: unknown): boolean {
  if (!isMapping(userAgents)) return false;
  const v = userAgents.os_login;
  if (v === undefined || v === null || v === false || v === "off") return false;
  if (v === true || v === "on") return true;
  throw new Error(
    `agents.os_login: must be on or off (got ${JSON.stringify(v)})`,
  );
}

export function setUserOsUser(on: boolean): void {
  const cfg = readUserConfig();
  writeUserConfig({
    ...cfg,
    agents: { ...(cfg.agents ?? {}), os_login: on ? "on" : "off" },
  } as UserConfig);
}

export function setUserAgentSandbox(id: string, on: boolean): void {
  if (!AGENT_KEY_RE.test(id) || AGENTS_RESERVED_KEYS.includes(id))
    throw new Error(
      `setUserAgentSandbox: ${JSON.stringify(id)} is not an agent id`,
    );
  let raw = "";
  try {
    raw = fs.readFileSync(USER_CONFIG_PATH, "utf-8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  let doc: yaml.Document;
  if (raw.trim()) {
    doc = yaml.parseDocument(raw);
    if (doc.errors.length)
      throw new Error(`config/local/user.yml: ${doc.errors[0]!.message}`);
  } else {
    doc = new yaml.Document({});
    doc.commentBefore =
      " Per-engineer preferences — gitignored, never committed";
  }
  const empty = (n: unknown) =>
    n === undefined || n === null || (yaml.isScalar(n) && n.value == null);
  const agents = doc.get("agents", true);
  if (empty(agents)) doc.set("agents", doc.createNode({}));
  else if (!yaml.isMap(agents))
    throw new Error("config/local/user.yml: agents must be a mapping");
  const block = doc.getIn(["agents", id], true);
  if (empty(block)) doc.setIn(["agents", id], doc.createNode({}));
  else if (!yaml.isMap(block))
    throw new Error(`config/local/user.yml: agents.${id} must be a mapping`);
  doc.setIn(["agents", id, "sandbox"], on ? "on" : "off");
  fs.mkdirSync(path.dirname(USER_CONFIG_PATH), { recursive: true });
  writeUserFile(USER_CONFIG_PATH, doc.toString({ lineWidth: 0 }));
}

export function clearUserAgentSandbox(id: string): boolean {
  if (!AGENT_KEY_RE.test(id) || AGENTS_RESERVED_KEYS.includes(id)) return false;
  let raw = "";
  try {
    raw = fs.readFileSync(USER_CONFIG_PATH, "utf-8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw err;
  }
  if (!raw.trim()) return false;
  const doc = yaml.parseDocument(raw);
  if (doc.errors.length)
    throw new Error(`config/local/user.yml: ${doc.errors[0]!.message}`);
  if (!doc.hasIn(["agents", id, "sandbox"])) return false;
  doc.deleteIn(["agents", id, "sandbox"]);
  const block = doc.getIn(["agents", id], true);
  if (yaml.isMap(block) && block.items.length === 0)
    doc.deleteIn(["agents", id]);
  writeUserFile(USER_CONFIG_PATH, doc.toString({ lineWidth: 0 }));
  return true;
}

export const USER_ONLY_WIDENING: readonly string[] = [
  "mcp.actions",
  "agents.*.grants",
  "agents.sandbox",
  "agents.*.sandbox",
  "agents.sandbox_sockets",
  "agents.os_login",
  "web.edge_unattested",
  "web.allow_plain_http_remote",
  "secrets.onepassword.token",
];

export function readUserConfig(): UserConfig {
  try {
    const raw = fs.readFileSync(USER_CONFIG_PATH, "utf-8");
    const parsed = yaml.parse(raw) as UserConfig | null;
    return parsed ?? {};
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw err;
  }
}

export function writeUserConfig(cfg: UserConfig, by?: string): void {
  fs.mkdirSync(path.dirname(USER_CONFIG_PATH), { recursive: true });
  const lines = [
    "# Per-engineer preferences — gitignored, never committed",
    yaml.stringify(cfg).trimEnd(),
  ];
  writeUserFile(USER_CONFIG_PATH, lines.join("\n") + "\n", { by, value: cfg });
}

export function mergeUserConfig(patch: Partial<UserConfig>): UserConfig {
  const current = readUserConfig();
  const next: UserConfig = { ...current };

  for (const [key, value] of Object.entries(patch) as Array<
    [keyof UserConfig, UserConfig[keyof UserConfig] | undefined]
  >) {
    if (value === undefined) {
      delete next[key];
    } else {
      next[key] = value as never;
    }
  }

  writeUserConfig(next);
  return next;
}

export function isPlaceholderGithubOrg(org: string): boolean {
  return /^(your[-_]?(github[-_]?)?org|<.*>|example[-_]?org)$/i.test(
    org.trim(),
  );
}

export function configuredGithubOrg(
  config: DenConfig = readDenConfig(),
): string | null {
  const org =
    typeof config.github_org === "string" ? config.github_org.trim() : "";
  return org && !isPlaceholderGithubOrg(org) ? org : null;
}

export function requireGithubOrg(config: DenConfig = readDenConfig()): string {
  const org = configuredGithubOrg(config);
  if (!org)
    throw new Error(
      `github_org is not set: add \`github_org: <your-org>\` to ${DEN_CONFIG_PATH}`,
    );
  return org;
}

function asConfigError<T>(
  read: () => T,
  file: string = product().configFile,
): T {
  try {
    return read();
  } catch (e) {
    if (isConfigError(e) || !(e instanceof Error)) throw e;
    const text = e.message.replace(/\s*\(got [\s\S]*\)$/, "");
    const at = text.indexOf(": ");
    const key = at > 0 ? text.slice(0, at) : text.split(/\s/)[0];
    const message = at > 0 ? text.slice(at + 2) : text;
    throw new ConfigError([{ file, key, message, text }]);
  }
}

export function sectionConfigError(
  section: "agents" | "sessions" | "web",
): ConfigError | null {
  let config: DenConfig;
  try {
    config = readDenConfig();
  } catch {
    return null;
  }
  try {
    if (section === "agents") readAgentsConfig(config, readUserConfigQuiet());
    else if (section === "web") readWebKeepAliveSeconds(config);
    else readSessionsConfig(config);
    return null;
  } catch (e) {
    if (isConfigError(e)) return e;
    if (section === "web" && e instanceof Error)
      return new ConfigError(e.message);
    throw e;
  }
}

let checked: {
  key: string;
  readAt: number;
  error: ConfigError | null;
} | null = null;

export function assertDenConfigValid(): void {
  let key: string;
  let st: fs.Stats;
  try {
    st = fs.statSync(DEN_CONFIG_PATH);
    key = `${st.mtimeMs}:${st.size}`;
  } catch {
    return;
  }
  if (
    checked?.key !== key ||
    !statSettled({ mtimeMs: st.mtimeMs }, checked.readAt)
  ) {
    const readAt = Date.now();
    let error: ConfigError | null = null;
    try {
      const parsed = yaml.parse(fs.readFileSync(DEN_CONFIG_PATH, "utf-8")) as {
        orgs?: unknown;
      } | null;
      validateOrgSources(parsed?.orgs, product().configFile);
    } catch (e) {
      if (!isConfigError(e)) return;
      error = e;
    }
    checked = { key, readAt, error };
  }
  if (checked.error) throw new ConfigError(checked.error.issues);
}

let orgsWaived = false;

export function waiveInvalidOrgs(): void {
  orgsWaived = true;
}

export function readDenConfig(): DenConfig {
  let base: DenConfig;
  try {
    const raw = fs.readFileSync(DEN_CONFIG_PATH, "utf-8");
    const parsed = yaml.parse(raw) as Partial<DenConfig> | null;
    let orgs = parsed?.orgs;
    try {
      validateOrgSources(orgs, product().configFile);
    } catch (e) {
      if (!orgsWaived || !isConfigError(e)) throw e;
      orgs = undefined;
    }
    const envs = Array.isArray(parsed?.environments)
      ? parsed.environments
      : ALL_ENVIRONMENTS;
    base = {
      environments: envs.filter((e): e is Environment =>
        ALL_ENVIRONMENTS.includes(e as Environment),
      ),
      production_envs: parsed?.production_envs,
      repos_root: parsed?.repos_root,
      github_org: parsed?.github_org,
      maintainer: parsed?.maintainer,
      orgs,
      graph: parsed?.graph,
      org: parsed?.org,
      applications: parsed?.applications,
      release: parsed?.release,
      service_env: parsed?.service_env,
      env_health_urls: parsed?.env_health_urls,
      security: parsed?.security,
      mcp: parsed?.mcp,
      server_agent: parsed?.server_agent,
      verify: parsed?.verify,
      agents: parsed?.agents,
      sessions: parsed?.sessions,
      web: parsed?.web,
      test_accounts: parsed?.test_accounts,
      defaults: parsed?.defaults,
      secrets: parsed?.secrets,
      skill_packs: parsed?.skill_packs,
      hub_editions: denYmlKey("hub_editions") ?? parsed?.hub_editions,
      install_mode: denYmlKey("install_mode") ?? parsed?.install_mode,
    };
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      base = { ...DEFAULT_CONFIG };
    } else {
      throw err;
    }
  }

  const user = readUserConfig();
  if (user.local_dev === false) {
    base.environments = base.environments.filter((e) => e !== "local");
  }

  return base;
}

function denYmlKey(key: string): unknown {
  try {
    const doc = yaml.parse(
      fs.readFileSync(path.join(ROOT, "den.yml"), "utf-8"),
    ) as Record<string, unknown> | null;
    return doc && typeof doc === "object" ? doc[key] : undefined;
  } catch {
    return undefined;
  }
}

export function getReposRoot(): string {
  const config = readDenConfig();
  return path.resolve(ROOT, config.repos_root ?? "..");
}

const DEFAULT_PRODUCTION_ENVS = ["prod", "production"];

export function productionEnvs(config: DenConfig = readDenConfig()): string[] {
  const listed = config.production_envs;
  return Array.isArray(listed) &&
    listed.every((e): e is string => typeof e === "string")
    ? listed
    : DEFAULT_PRODUCTION_ENVS;
}

export function isProductionEnv(env: string, config?: DenConfig): boolean {
  let listed: string[];
  try {
    listed = productionEnvs(config ?? readDenConfig());
  } catch {
    listed = DEFAULT_PRODUCTION_ENVS;
  }
  return listed.includes(env);
}

export function orgEnvironments(config: DenConfig = readDenConfig()): string[] {
  return [...new Set<string>(["local", ...config.environments])];
}

export function isLocalEnabled(): boolean {
  return readDenConfig().environments.includes("local");
}


export interface SecurityConfig {
  owned_hosts?: string[];
  auto_targets?: boolean;
}

export const DEFAULT_SECURITY_OWNED_HOSTS: readonly string[] = [];

export function readSecurityOwnedHosts(
  config: DenConfig = readDenConfig(),
): string[] {
  const hosts = config.security?.owned_hosts;
  const list = Array.isArray(hosts) ? hosts : DEFAULT_SECURITY_OWNED_HOSTS;
  return list
    .filter((h): h is string => typeof h === "string")
    .map((h) => h.trim().toLowerCase())
    .filter((h) => h.length > 0);
}

export function readSecurityAutoTargets(
  config: DenConfig = readDenConfig(),
): boolean {
  return config.security?.auto_targets === true;
}


export const MCP_ACTIONS = [
  "service_up",
  "service_down",
  "service_restart",
  "workspace_sync",
  "run_tests",
  "agent_resume",
  "agent_import",
] as const;
export type McpAction = (typeof MCP_ACTIONS)[number];

export interface ServerAgentConfig {
  self_update?: "ask" | "auto";
  folder?: string;
  git?: "pr" | "push";
  update_wait_seconds?: number;
  prompt_check_seconds?: number;
  update_check_minutes?: number;
  update_wait_checks?: number;
  pin_commit?: "push" | "pr" | "off";
  security_update_skips_questions?: boolean;
  security_update_skips_busy?: boolean;
  update_restart_wait_seconds?: number;
}

export interface ResolvedServerAgentConfig {
  selfUpdate: "ask" | "auto";
  selfUpdateFrom: "user" | "org" | "default";
  teamSelfUpdateIgnored: boolean;
  folder: string;
  git: "pr" | "push";
  updateWaitMs: number;
  promptCheckMs: number;
  updateCheckMs: number;
  role: "lead" | "follower";
  roleWhy: RoleWhy;
  maintainer: string | null;
  updateWaitChecks: number;
  pinCommit: "push" | "pr" | "off";
  securityUpdateSkipsQuestions: boolean;
  securityUpdateSkipsBusy: boolean;
  updateRestartWaitMs: number;
}

export const UPDATE_RESTART_WAIT_SECONDS_DEFAULT = 900;

export const UPDATE_WAIT_CHECKS_DEFAULT = 2;

export const UPDATE_CHECK_MINUTES_DEFAULT = 30;

export const PROMPT_CHECK_SECONDS_DEFAULT = 2;

export const UPDATE_WAIT_SECONDS_DEFAULT = 180;

export function readServerAgentConfig(
  config: DenConfig = readDenConfig(),
  root: string = getDistRoot(),
  user: UserConfig = readUserConfig(),
  signedIn: string | null = readWebOwner()?.login ?? null,
): ResolvedServerAgentConfig {
  const sa = config.server_agent ?? {};
  const v = user.server_agent?.self_update;
  if (v !== undefined && v !== "ask" && v !== "auto")
    throw new Error(
      `server_agent.self_update (user.yml): ask or auto, not ${JSON.stringify(v)}`,
    );
  const g = sa.git;
  if (g !== undefined && g !== "pr" && g !== "push")
    throw new Error(`server_agent.git: pr or push, not ${JSON.stringify(g)}`);
  const f = sa.folder;
  if (f !== undefined && (typeof f !== "string" || !f.trim()))
    throw new Error(
      `server_agent.folder: a folder, relative to the distribution root (got ${JSON.stringify(f)})`,
    );
  const folder = path.resolve(root, f?.trim() || ".");
  if (!fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory())
    throw new Error(`server_agent.folder: ${folder} is not a folder`);
  const w = sa.update_wait_seconds;
  if (
    w !== undefined &&
    (typeof w !== "number" || !Number.isFinite(w) || w < 10)
  )
    throw new Error(
      `server_agent.update_wait_seconds: seconds, 10 or more (got ${JSON.stringify(w)})`,
    );
  const pc = sa.prompt_check_seconds;
  if (
    pc !== undefined &&
    (typeof pc !== "number" || !Number.isFinite(pc) || pc < 0.5 || pc > 60)
  )
    throw new Error(
      `server_agent.prompt_check_seconds: seconds, 0.5 to 60 (got ${JSON.stringify(pc)})`,
    );
  const uc = sa.update_check_minutes;
  if (
    uc !== undefined &&
    (typeof uc !== "number" || !Number.isFinite(uc) || (uc !== 0 && uc < 5))
  )
    throw new Error(
      `server_agent.update_check_minutes: minutes, 5 or more, or 0 for never (got ${JSON.stringify(uc)})`,
    );
  const wc = sa.update_wait_checks;
  if (
    wc !== undefined &&
    (typeof wc !== "number" || !Number.isInteger(wc) || wc < 1)
  )
    throw new Error(
      `server_agent.update_wait_checks: a whole number, 1 or more (got ${JSON.stringify(wc)})`,
    );
  const pcm = user.server_agent?.pin_commit ?? sa.pin_commit;
  if (pcm !== undefined && pcm !== "push" && pcm !== "pr" && pcm !== "off")
    throw new Error(
      `server_agent.pin_commit: push, pr or off, not ${JSON.stringify(pcm)}`,
    );
  const ssq = sa.security_update_skips_questions;
  if (ssq !== undefined && typeof ssq !== "boolean")
    throw new Error(
      `server_agent.security_update_skips_questions: true or false, not ${JSON.stringify(ssq)}`,
    );
  const ssb = sa.security_update_skips_busy;
  if (ssb !== undefined && typeof ssb !== "boolean")
    throw new Error(
      `server_agent.security_update_skips_busy: true or false, not ${JSON.stringify(ssb)}`,
    );
  const rw = sa.update_restart_wait_seconds;
  if (
    rw !== undefined &&
    (typeof rw !== "number" || !Number.isFinite(rw) || rw < 0)
  )
    throw new Error(
      `server_agent.update_restart_wait_seconds: seconds, 0 or more (got ${JSON.stringify(rw)})`,
    );
  const role = user.server_agent?.role;
  if (role !== undefined && role !== "lead" && role !== "follower")
    throw new Error(
      `server_agent.role (user.yml): lead or follower, not ${JSON.stringify(role)}`,
    );
  const maintainer = maintainerOf(config.maintainer);
  const derived = resolveRole({ maintainer, signedIn, override: role });
  const t = sa.self_update;
  const pending = v === undefined && (t === "ask" || t === "auto");
  return {
    selfUpdate: v ?? (pending ? t : "ask"),
    selfUpdateFrom: v !== undefined ? "user" : pending ? "org" : "default",
    teamSelfUpdateIgnored: v !== undefined && t !== undefined,
    folder,
    git: g ?? "pr",
    updateWaitMs: Math.round((w ?? UPDATE_WAIT_SECONDS_DEFAULT) * 1000),
    promptCheckMs: Math.round((pc ?? PROMPT_CHECK_SECONDS_DEFAULT) * 1000),
    updateCheckMs: Math.round((uc ?? UPDATE_CHECK_MINUTES_DEFAULT) * 60_000),
    role: derived.role,
    roleWhy: derived.why,
    maintainer,
    updateWaitChecks: wc ?? UPDATE_WAIT_CHECKS_DEFAULT,
    pinCommit: (pcm as "push" | "pr" | "off" | undefined) ?? "push",
    securityUpdateSkipsQuestions: ssq ?? true,
    securityUpdateSkipsBusy: ssb ?? true,
    updateRestartWaitMs: Math.round(
      (rw ?? UPDATE_RESTART_WAIT_SECONDS_DEFAULT) * 1000,
    ),
  };
}

export function migrateSelfUpdate(
  config: DenConfig = readDenConfig(),
  d: {
    read?: () => UserConfig;
    merge?: (p: Partial<UserConfig>) => unknown;
    audit?: (r: ConfigAuditRow) => void;
    at?: Date;
  } = {},
): { value: "ask" | "auto"; from: "team" | "default" } | null {
  const read = d.read ?? readUserConfig;
  const merge = d.merge ?? mergeUserConfig;
  const audit = d.audit ?? auditConfig;
  const user = read();
  const had = user.server_agent ?? {};
  if (had.self_update !== undefined) return null;
  const t = config.server_agent?.self_update;
  if (t !== undefined && t !== "ask" && t !== "auto") return null;
  const file = product().configFile;
  const day = (d.at ?? new Date()).toISOString().slice(0, 10);
  const value = t ?? "ask";
  const from = t ? "team" : "default";
  merge({
    server_agent: {
      ...had,
      self_update: value,
      ...(t ? { self_update_from: `${file}, ${day}` } : {}),
    },
  });
  audit({
    verb: "config-write",
    detail: t
      ? `server_agent.self_update: ${value}, copied from ${file} to config/local/user.yml (it is the person's from 0.4.48; the value in ${file} does nothing now)`
      : `server_agent.self_update: ask written to config/local/user.yml (the default; it is the person's from 0.4.48, set in that file)`,
  });
  return { value, from };
}

export interface McpConfig {
  actions?: string[];
  run_tests?: { envs?: string[] };
  logs?: { remote?: boolean };
  approvals?: boolean;
}

export interface ResolvedMcpConfig {
  actions: McpAction[];
  notReadFromOrg?: string[];
  runTestsEnvs: Environment[];
  logsRemote: boolean;
  approvals: boolean;
  heldWaitMinutes?: number;
}

export function readMcpConfig(
  config?: DenConfig,
  user?: UserConfig,
): ResolvedMcpConfig {
  const c = config ?? readDenConfig();
  const u = user ?? (config ? {} : readUserConfigQuiet());
  const raw = c.mcp ?? {};
  const orgActions = Array.isArray(raw.actions) ? raw.actions : [];
  const mine = u.mcp?.actions;
  if (mine !== undefined && mine !== null && !Array.isArray(mine))
    throw new Error(
      `mcp.actions: a list of action names (user.yml; got ${JSON.stringify(mine)})`,
    );
  const actions = ((mine as unknown[] | undefined) ?? []).map((a) => {
    if (!(MCP_ACTIONS as readonly string[]).includes(String(a)))
      throw new Error(
        `mcp.actions: unknown action "${String(a)}" (known: ${MCP_ACTIONS.join(", ")})`,
      );
    return a as McpAction;
  });
  const envList = raw.run_tests?.envs;
  const runTestsEnvs = (Array.isArray(envList) ? envList : ["local"]).map(
    (e) => {
      if (!ALL_ENVIRONMENTS.includes(e as Environment))
        throw new Error(
          `mcp.run_tests.envs: unknown environment "${String(e)}" (known: ${ALL_ENVIRONMENTS.join(", ")})`,
        );
      return e as Environment;
    },
  );
  if (raw.approvals !== undefined && typeof raw.approvals !== "boolean")
    throw new Error(
      `mcp.approvals: true or false, not ${JSON.stringify(raw.approvals)}`,
    );
  return {
    actions: [...new Set(actions)],
    ...(orgActions.length ? { notReadFromOrg: ["mcp.actions"] } : {}),
    runTestsEnvs: [...new Set(runTestsEnvs)],
    logsRemote: raw.logs?.remote === true,
    approvals: raw.approvals !== false,
  };
}


export interface AgentsConfig {
  max_concurrent?: number;
  max_per_project?: number;
  persona_packs?: (string | PersonaPackConfig)[];
  default_pack?: Partial<Guardrails>;
  runtime_catalog?: unknown[];
  rotate?: { after_compactions?: unknown; standing?: unknown };
  helpers?: {
    active_minutes?: unknown;
    row_max?: unknown;
    collapse_done_minutes?: unknown;
  };
  subagents?: { model?: unknown };
  claude_ai_connectors?: unknown;
  turn_read_max_mb?: unknown;
  exited_shell_minutes?: unknown;
  coach?: unknown;
  uploads?: { max_bytes?: unknown; keep_days?: unknown; dir?: unknown };
  api_only_engines?: { clis?: unknown; dirs?: unknown };
  env_hold?: unknown;
  env_allow?: unknown;
  env_guard?: unknown;
  [agentId: string]: unknown;
}

export interface PersonaPackConfig {
  path: string;
  hooks?: boolean;
  instructions?: boolean;
}

export const DEFAULT_AGENTS_MAX_CONCURRENT = 4;
export const DEFAULT_AGENTS_MAX_PER_PROJECT = 0;

export const RESTART_WAIT_MINUTES_DEFAULT = 120;

export const ROTATION_WAIT_MINUTES_DEFAULT = 240;
export const UNASKED_EXIT_WINDOW_MINUTES_DEFAULT = 10;
export const HANDOFF_QUEUE_MINUTES_DEFAULT = 30;
export const DRAFT_HOLD_MAX_MINUTES = {
  default: 30,
  min: 1,
  max: 1440,
} as const;
export const DRAFT_HOLD_MAX_MINUTES_DEFAULT = DRAFT_HOLD_MAX_MINUTES.default;

export function agentsDraftHoldMaxMinutes(
  read: () => UserConfig = readUserConfig,
): number {
  const v = read().agents?.draft_hold_max_minutes;
  if (v === undefined || v === null) return DRAFT_HOLD_MAX_MINUTES.default;
  if (
    typeof v === "number" &&
    Number.isFinite(v) &&
    v >= DRAFT_HOLD_MAX_MINUTES.min &&
    v <= DRAFT_HOLD_MAX_MINUTES.max
  )
    return v;
  throw new Error(
    `agents.draft_hold_max_minutes: minutes, ${DRAFT_HOLD_MAX_MINUTES.min} to ${DRAFT_HOLD_MAX_MINUTES.max} (got ${JSON.stringify(v)})`,
  );
}

export const SUBAGENTS_PER_AGENT_SLOT = 2;

const AGENT_MINUTE_KEYS = [
  ["restart_wait_minutes", "restartWaitMs", false],
  ["rotation_wait_minutes", "rotationWaitMs", false],
  ["unasked_exit_window_minutes", "unaskedExitWindowMs", true],
  ["lock_wait_minutes", "lockWaitMs", false],
  ["handoff_queue_minutes", "handoffQueueMs", false],
] as const;

export const TOKEN_PEER_WAIT_MS_DEFAULT = 30_000;

export const AGENTS_RESERVED_KEYS = [
  "max_concurrent",
  "max_subagents",
  "subagents_respect_load_hold",
  "restart_after_update",
  "max_per_project",
  "token_binding",
  "token_peer_wait_ms",
  "persona_packs",
  "runtime_catalog",
  "default_pack",
  "rotate",
  "helpers",
  "turn_read_max_mb",
  "restart_wait_minutes",
  "rotation_wait_minutes",
  "unasked_exit_window_minutes",
  "handoff_queue_minutes",
  "draft_hold_max_minutes",
  "lock_wait_minutes",
  "exited_shell_minutes",
  "uploads",
  "api_only_engines",
  "files",
  "categories",
  "roles",
  "subagents",
  "claude_ai_connectors",
  "coach",
  "issue_writes",
  "issue_writes_per_hour",
  "issue_writes_visibility_minutes",
  "issue_writes_public",
  "env_hold",
  "env_allow",
  "env_allow_agents",
  "env_guard",
  "env_hold_existing",
  "resume",
  "sandbox",
  "sandbox_sockets",
  "os_login",
];

function isGitSettings(block: unknown): boolean {
  return (
    isMapping(block) &&
    Object.keys(block).some((k) => k !== "grants" && k !== "sandbox")
  );
}

export interface AgentGrantsConfig {
  grants: string[];
  sandbox?: boolean;
  sandboxRequired?: boolean;
  skillPacks?: unknown;
}

const SANDBOX_IN_USER_YML = (key: string) =>
  `${key}: set it in config/local/user.yml, which agents can't write`;

function sandboxValue(
  v: unknown,
  where: string,
): { on: boolean; required: boolean } | undefined {
  if (v === undefined || v === null) return undefined;
  if (v === true || v === "on") return { on: true, required: false };
  if (v === false || v === "off") return { on: false, required: false };
  if (v === "required") return { on: true, required: true };
  throw new Error(
    `${where}: must be on, off or required (got ${JSON.stringify(v)})`,
  );
}

export type InstallMode = "personal" | "strict";
export const INSTALL_MODES: readonly InstallMode[] = ["personal", "strict"];

export type InstallModeFrom = "den.yml" | "user.yml" | "default";

function installModeValue(v: unknown): InstallMode | undefined {
  if (v === undefined) return undefined;
  return v === "personal" ? "personal" : "strict";
}

export function resolveInstallMode(
  u: UserConfig,
  d: Pick<DenConfig, "install_mode">,
): { mode: InstallMode; from: InstallModeFrom } {
  const den = installModeValue(d.install_mode);
  const mine = installModeValue(u.install_mode);
  if (den === "strict") return { mode: "strict", from: "den.yml" };
  if (mine) return { mode: mine, from: "user.yml" };
  if (den) return { mode: den, from: "den.yml" };
  return { mode: "personal", from: "default" };
}

export function readInstallMode(
  u: UserConfig,
  d: Pick<DenConfig, "install_mode">,
): InstallMode {
  return resolveInstallMode(u, d).mode;
}

export interface ResolvedAgentsConfig {
  maxConcurrent: number;
  maxSubagents?: number;
  subagentsRespectLoadHold?: boolean;
  restartAfterUpdate?: boolean;
  skillPacks?: { den: unknown; user: unknown };
  maxPerProject: number;
  mode?: InstallMode;
  modeFrom?: InstallModeFrom;
  sandbox?: boolean;
  sandboxRequired?: boolean;
  sandboxSockets?: string[];
  tokenBinding?: boolean;
  notReadFromOrg?: string[];
  notAgentBlocks?: { id: string; keys: string[] }[];
  tokenPeerWaitMs?: number;
  personaPacks: string[];
  packGuardrails?: (Partial<Guardrails> | undefined)[];
  defaultPackGuardrails?: Partial<Guardrails>;
  agents: Record<string, AgentGrantsConfig>;
  runtimeCatalog: CatalogEntry[];
  rotate?: RotateSettings;
  rotateOrg?: OrgRotate;
  git?: AgentGitBlock;
  helpers?: HelperSettings;
  turnReadMaxBytes?: number;
  restartWaitMs: number;
  rotationWaitMs?: number;
  unaskedExitWindowMs: number;
  handoffQueueMs: number;
  draftHoldMaxMs?: number;
  lockWaitMs?: number;
  exitedShellMinutes?: number;
  coach?: CoachSettings;
  uploads?: UploadSettings;
  files?: FileSettings;
  categories?: Category[];
  roles?: RolesConfig;
  subagents?: SubagentSettings;
  envHold?: EnvHoldSettings;
}

export function helpersBlock(v: unknown): HelperSettings {
  const out = { ...HELPER_DEFAULTS };
  if (v === undefined || v === null) return out;
  if (!isMapping(v))
    throw new Error(
      `agents.helpers: must be a mapping of active_minutes, row_max, read_max_mb, facts_cache_mb, refresh_seconds, list_wait_seconds, reader_rest_ms (got ${JSON.stringify(v)})`,
    );
  for (const [k, x] of Object.entries(v)) {
    if (k === "row_max") {
      if (typeof x !== "number" || !Number.isInteger(x) || x < 1 || x > 1000)
        throw new Error(
          `agents.helpers.row_max: must be a whole number from 1 to 1000 (got ${JSON.stringify(x)})`,
        );
      out.rowMax = x;
      continue;
    }
    if (k === "refresh_seconds") {
      if (typeof x !== "number" || !Number.isFinite(x) || x < 0 || x > 3600)
        throw new Error(
          `agents.helpers.refresh_seconds: must be a number of seconds, from 0 to 3600 (got ${JSON.stringify(x)})`,
        );
      out.refreshSeconds = x;
      continue;
    }
    if (k === "list_wait_seconds") {
      if (typeof x !== "number" || !Number.isFinite(x) || x < 0 || x > 60)
        throw new Error(
          `agents.helpers.list_wait_seconds: must be a number of seconds, from 0 to 60 (got ${JSON.stringify(x)})`,
        );
      out.listWaitSeconds = x;
      continue;
    }
    if (k === "reader_rest_ms") {
      if (typeof x !== "number" || !Number.isFinite(x) || x < 0 || x > 1000)
        throw new Error(
          `agents.helpers.reader_rest_ms: must be a number of milliseconds, from 0 to 1000 (got ${JSON.stringify(x)})`,
        );
      out.readerRestMs = x;
      continue;
    }
    if (k === "facts_cache_mb") {
      if (typeof x !== "number" || !Number.isFinite(x) || x <= 0 || x > 4096)
        throw new Error(
          `agents.helpers.facts_cache_mb: must be a number of MB, above 0 and at most 4096 (got ${JSON.stringify(x)})`,
        );
      out.factsCacheMb = x;
      continue;
    }
    if (k === "read_max_mb") {
      if (typeof x !== "number" || !Number.isFinite(x) || x <= 0 || x > 4096)
        throw new Error(
          `agents.helpers.read_max_mb: must be a number of MB, above 0 and at most 4096 (got ${JSON.stringify(x)})`,
        );
      out.readMaxMb = x;
      continue;
    }
    const key =
      k === "active_minutes"
        ? "activeMinutes"
        : k === "collapse_done_minutes"
          ? "collapseDoneMinutes"
          : null;
    if (!key)
      throw new Error(
        `agents.helpers.${k}: unknown key (agents.helpers takes active_minutes, row_max, read_max_mb, facts_cache_mb, refresh_seconds, list_wait_seconds, reader_rest_ms)`,
      );
    if (typeof x !== "number" || !Number.isFinite(x) || x <= 0 || x > 100_000)
      throw new Error(
        `agents.helpers.${k}: must be a number of minutes, above 0 and at most 100000 (got ${JSON.stringify(x)})`,
      );
    out[key] = x;
  }
  return out;
}

export function rotateOrgBlock(v: unknown): {
  settings: RotateSettings;
  org: OrgRotate;
} {
  const out: RotateSettings = { ...DEFAULT_ROTATE };
  const org: OrgRotate = {};
  if (v === undefined || v === null) return { settings: out, org };
  if (!isMapping(v))
    throw new Error(
      "agents.rotate: must be a mapping ({ after_compactions: <n>|never, on_due: auto|ask|off, on_pr_merged: true|false })",
    );
  for (const [k, x] of Object.entries(v)) {
    if (k === "after_compactions" || k === "on_due" || k === "on_pr_merged") {
      const bad = checkRotateValue(k, x);
      if (bad) throw new Error(`agents.rotate.${bad}`);
      (org as Record<string, unknown>)[k] = x;
      if (k === "after_compactions")
        out.afterCompactions = x === "never" ? 0 : (x as number);
    } else if (k === "standing") {
      if (typeof x !== "boolean")
        throw new Error(
          `agents.rotate.standing: must be true or false (got ${JSON.stringify(x)})`,
        );
      out.standing = x;
      org.standing = x;
    } else
      throw new Error(
        `agents.rotate.${k}: unknown key (takes after_compactions, on_due, on_pr_merged)`,
      );
  }
  return { settings: out, org };
}

const AGENT_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

const isMapping = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

function guardrailsBlock(
  v: unknown,
  where: string,
  withPath: boolean,
): Partial<Guardrails> {
  if (v === undefined || v === null) return {};
  if (!isMapping(v))
    throw new Error(
      `${where}: must be a mapping ({ hooks: true|false, instructions: true|false })`,
    );
  const out: Partial<Guardrails> = {};
  for (const [k, x] of Object.entries(v)) {
    if (withPath && k === "path") continue;
    if (k !== "hooks" && k !== "instructions")
      throw new Error(
        `${where}.${k}: unknown key (takes ${withPath ? "path, " : ""}hooks, instructions)`,
      );
    if (typeof x !== "boolean")
      throw new Error(
        `${where}.${k}: must be true or false (got ${JSON.stringify(x)})`,
      );
    out[k] = x;
  }
  return out;
}

export const DEFAULT_EXITED_SHELL_MINUTES = 10;

export function readAgentsConfig(
  config?: DenConfig,
  user?: UserConfig,
): ResolvedAgentsConfig {
  const c = config ?? readDenConfig();
  const u = user ?? (config ? {} : readUserConfigQuiet());
  const mine = userAgentsLimits(u);
  const theirs = c.agents as unknown;
  const merged =
    Object.keys(mine).length && (theirs === undefined || isMapping(theirs))
      ? { ...c, agents: { ...(theirs ?? {}), ...mine } as DenConfig["agents"] }
      : c;
  const out = asConfigError(() => parseAgentsConfig(merged));
  const judgeOn = asConfigError(
    () => userJudgeEnabled(u),
    path.relative(ROOT, USER_CONFIG_PATH),
  );
  out.coach = asConfigError(
    () => userCoach(out.coach, u.agents?.coach, judgeOn === true),
    path.relative(ROOT, USER_CONFIG_PATH),
  );
  out.skillPacks = { den: c.skill_packs, user: u.skill_packs };
  out.maxSubagents ??= SUBAGENTS_PER_AGENT_SLOT * out.maxConcurrent;
  out.subagentsRespectLoadHold ??= true;
  out.restartAfterUpdate ??= true;
  asConfigError(
    () => {
      const m = resolveInstallMode(u, c);
      out.mode = m.mode;
      out.modeFrom = m.from;
      if (out.mode === "personal") out.sandbox = false;
      applyUserSandbox(out, u.agents);
    },
    path.relative(ROOT, USER_CONFIG_PATH),
  );
  out.envHold = asConfigError(
    () => checkEnvHoldConfig((u.agents ?? {}) as Record<string, unknown>),
    path.relative(ROOT, USER_CONFIG_PATH),
  );
  if (out.envHold && out.mode === "personal" && !out.envHold.holdSet)
    out.envHold.hold = [];
  const myGit = u.agents?.git;
  const agentCalledGit =
    isMapping(myGit) &&
    Object.keys(myGit).length > 0 &&
    Object.keys(myGit).every((k) => k === "grants" || k === "sandbox");
  if (myGit !== undefined && myGit !== null && !agentCalledGit) {
    const g = asConfigError(
      () => gitSigningBlock(myGit),
      path.relative(ROOT, USER_CONFIG_PATH),
    );
    if (g) out.git = g;
  }
  return out;
}

function userJudgeEnabled(u: UserConfig): boolean {
  const v = u.agents?.coach?.judge?.enabled;
  if (v === undefined || v === null) return false;
  if (typeof v !== "boolean")
    throw new Error(
      `agents.coach.judge.enabled must be true or false (got ${JSON.stringify(v)})`,
    );
  return v;
}

export const AGENTS_USER_LIMIT_KEYS = [
  "max_concurrent",
  "max_subagents",
  "subagents_respect_load_hold",
  "restart_after_update",
  "max_per_project",
  "token_peer_wait_ms",
  "turn_read_max_mb",
  "restart_wait_minutes",
  "rotation_wait_minutes",
  "unasked_exit_window_minutes",
  "handoff_queue_minutes",
  "lock_wait_minutes",
  "exited_shell_minutes",
] as const;

export const AGENTS_SETTINGS_KEYS = AGENTS_USER_LIMIT_KEYS;

function userAgentsLimits(u: UserConfig): Record<string, unknown> {
  const a = u.agents as unknown;
  if (!isMapping(a)) return {};
  const mine: Record<string, unknown> = {};
  for (const k of AGENTS_USER_LIMIT_KEYS)
    if (a[k] !== undefined && a[k] !== null) mine[k] = a[k];
  if (Object.keys(mine).length)
    asConfigError(
      () => parseAgentsConfig({ agents: mine } as unknown as DenConfig),
      path.relative(ROOT, USER_CONFIG_PATH),
    );
  return mine;
}

export function agentsLimitValueError(
  key: string,
  value: unknown,
): string | null {
  if (!(AGENTS_SETTINGS_KEYS as readonly string[]).includes(key))
    return `agents.${key}: not a limit Settings sets (it takes ${AGENTS_SETTINGS_KEYS.join(", ")})`;
  try {
    parseAgentsConfig({ agents: { [key]: value } } as unknown as DenConfig);
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

const AGENT_LIMIT_DEFAULTS: Readonly<
  Record<(typeof AGENTS_USER_LIMIT_KEYS)[number], number | boolean>
> = {
  max_concurrent: DEFAULT_AGENTS_MAX_CONCURRENT,
  max_subagents: SUBAGENTS_PER_AGENT_SLOT * DEFAULT_AGENTS_MAX_CONCURRENT,
  subagents_respect_load_hold: true,
  restart_after_update: true,
  max_per_project: DEFAULT_AGENTS_MAX_PER_PROJECT,
  token_peer_wait_ms: TOKEN_PEER_WAIT_MS_DEFAULT,
  turn_read_max_mb: TURN_READ_MAX_BYTES / (1024 * 1024),
  restart_wait_minutes: RESTART_WAIT_MINUTES_DEFAULT,
  rotation_wait_minutes: ROTATION_WAIT_MINUTES_DEFAULT,
  unasked_exit_window_minutes: UNASKED_EXIT_WINDOW_MINUTES_DEFAULT,
  handoff_queue_minutes: HANDOFF_QUEUE_MINUTES_DEFAULT,
  lock_wait_minutes: LOCK_WAIT_MINUTES_DEFAULT,
  exited_shell_minutes: DEFAULT_EXITED_SHELL_MINUTES,
};

export type LimitSource = "user.yml" | "den.yml" | "default";

export function agentLimitInForce(
  key: string,
  user: UserConfig,
  den: DenConfig,
): { value: unknown; from: LimitSource } | undefined {
  if (!Object.hasOwn(AGENT_LIMIT_DEFAULTS, key)) return undefined;
  const pick = (b: unknown) => {
    const v = isMapping(b) ? (b as Record<string, unknown>)[key] : undefined;
    return v === null ? undefined : v;
  };
  const mine = pick(user.agents);
  if (mine !== undefined) return { value: mine, from: "user.yml" };
  const theirs = pick((den as { agents?: unknown }).agents);
  if (theirs !== undefined) return { value: theirs, from: "den.yml" };
  if (key === "max_subagents") {
    const slots = agentLimitInForce("max_concurrent", user, den)?.value;
    if (typeof slots === "number")
      return { value: SUBAGENTS_PER_AGENT_SLOT * slots, from: "default" };
  }
  return {
    value: AGENT_LIMIT_DEFAULTS[key as keyof typeof AGENT_LIMIT_DEFAULTS],
    from: "default",
  };
}

export function limitInForce(
  dotted: string,
  user: UserConfig,
  den: DenConfig,
): { value: unknown; from: LimitSource } | undefined {
  const [block, key, ...rest] = dotted.split(".");
  if (!key || rest.length) return undefined;
  if (block === "agents") return agentLimitInForce(key, user, den);
  if (block !== "sessions" || !SESSIONS_KEYS.includes(key)) return undefined;
  const has = (b: unknown) => isMapping(b) && Object.hasOwn(b, key);
  try {
    const camel = key.replace(/_(\w)/g, (_, c: string) => c.toUpperCase());
    const value = readSessionsConfig(den, user)[
      camel as keyof ResolvedSessionsConfig
    ];
    return {
      value,
      from: has(user.sessions)
        ? "user.yml"
        : has((den as { sessions?: unknown }).sessions)
          ? "den.yml"
          : "default",
    };
  } catch {
    return undefined;
  }
}

export function agentsLimitInForce(key: string): unknown {
  return agentLimitInForce(key, readUserConfigQuiet(), readDenConfig())?.value;
}

export function agentsUserDrift(
  config?: DenConfig,
  user?: UserConfig,
): { key: string; mine: unknown; theirs: unknown }[] {
  try {
    const c = config ?? readDenConfig();
    const u = user ?? (config ? {} : readUserConfigQuiet());
    const theirs = isMapping(c.agents)
      ? (c.agents as Record<string, unknown>)
      : {};
    const mine = isMapping(u.agents)
      ? (u.agents as Record<string, unknown>)
      : {};
    return AGENTS_USER_LIMIT_KEYS.filter(
      (k) =>
        mine[k] !== undefined &&
        mine[k] !== null &&
        theirs[k] !== undefined &&
        theirs[k] !== null &&
        JSON.stringify(mine[k]) !== JSON.stringify(theirs[k]),
    ).map((key) => ({ key, mine: mine[key], theirs: theirs[key] }));
  } catch {
    return [];
  }
}

export function applyUserSandbox(
  out: ResolvedAgentsConfig,
  userAgents: unknown,
): void {
  if (!isMapping(userAgents)) return;
  const all = sandboxValue(userAgents.sandbox, "agents.sandbox");
  if (all !== undefined) {
    out.sandbox = all.on;
    out.sandboxRequired = all.required;
  }
  const socks = userAgents.sandbox_sockets;
  if (socks !== undefined && socks !== null) {
    if (
      !Array.isArray(socks) ||
      !socks.every((x) => typeof x === "string" && path.isAbsolute(x))
    )
      throw new Error(
        `agents.sandbox_sockets: a list of absolute folder paths (got ${JSON.stringify(socks)})`,
      );
    out.sandboxSockets = [...new Set(socks as string[])];
  }
  for (const [id, block] of Object.entries(userAgents)) {
    if (AGENTS_RESERVED_KEYS.includes(id) || id === "sandbox_sockets") continue;
    if (!AGENT_KEY_RE.test(id) || !isMapping(block)) continue;
    const keys = Object.keys(block);
    if (
      !keys.length ||
      !keys.every(
        (k) => k === "grants" || k === "sandbox" || k === "skill_packs",
      )
    ) {
      if (keys.some((k) => /^(grant|sandbox)/i.test(k)))
        (out.notAgentBlocks ??= []).push({ id, keys });
      continue;
    }
    const where = `agents.${id}`;
    if (block.grants !== undefined) {
      const grants = block.grants;
      if (!Array.isArray(grants))
        throw new Error(
          `${where}.grants: must be a list of project names (got ${JSON.stringify(grants)})`,
        );
      grants.forEach((g, i) => {
        if (typeof g !== "string" || !AGENT_KEY_RE.test(g))
          throw new Error(
            `${where}.grants[${i}]: ${JSON.stringify(g)} is not a project name`,
          );
      });
      out.agents[id] = {
        ...(out.agents[id] ?? {}),
        grants: [...new Set(grants as string[])],
      };
    }
    if (block.skill_packs !== undefined && block.skill_packs !== null)
      out.agents[id] = {
        ...(out.agents[id] ?? { grants: [] }),
        skillPacks: block.skill_packs,
      };
    const one = sandboxValue(block.sandbox, `${where}.sandbox`);
    if (one === undefined) continue;
    out.agents[id] = {
      ...(out.agents[id] ?? { grants: [] }),
      sandbox: one.on,
      ...(one.required ? { sandboxRequired: true } : {}),
    };
  }
}

export function userConfigOrStrict(read: () => UserConfig): UserConfig {
  try {
    return read();
  } catch {
    return { install_mode: "strict" };
  }
}

function readUserConfigQuiet(): UserConfig {
  return userConfigOrStrict(readUserConfig);
}

function parseAgentsConfig(config: DenConfig): ResolvedAgentsConfig {
  const raw = (config.agents ?? {}) as unknown;
  if (!isMapping(raw))
    throw new Error(`agents: must be a mapping (got ${JSON.stringify(raw)})`);
  const tb = (raw as { token_binding?: unknown }).token_binding;
  if (tb !== undefined && typeof tb !== "boolean")
    throw new Error(
      `agents.token_binding: true or false (got ${JSON.stringify(tb)})`,
    );
  const pw = (raw as { token_peer_wait_ms?: unknown }).token_peer_wait_ms;
  if (
    pw !== undefined &&
    (typeof pw !== "number" || !Number.isInteger(pw) || pw < 0 || pw > 600_000)
  )
    throw new Error(
      `agents.token_peer_wait_ms: a whole number of ms from 0 to 600000 (got ${JSON.stringify(pw)})`,
    );
  const out: ResolvedAgentsConfig = {
    maxConcurrent: DEFAULT_AGENTS_MAX_CONCURRENT,
    maxPerProject: DEFAULT_AGENTS_MAX_PER_PROJECT,
    restartWaitMs: RESTART_WAIT_MINUTES_DEFAULT * 60_000,
    rotationWaitMs: ROTATION_WAIT_MINUTES_DEFAULT * 60_000,
    unaskedExitWindowMs: UNASKED_EXIT_WINDOW_MINUTES_DEFAULT * 60_000,
    handoffQueueMs: HANDOFF_QUEUE_MINUTES_DEFAULT * 60_000,
    tokenBinding: tb !== false,
    tokenPeerWaitMs: typeof pw === "number" ? pw : TOKEN_PEER_WAIT_MS_DEFAULT,
    personaPacks: [],
    packGuardrails: [],
    defaultPackGuardrails: guardrailsBlock(
      raw.default_pack,
      "agents.default_pack",
      false,
    ),
    agents: {},
    runtimeCatalog: validateCatalog(
      raw.runtime_catalog,
      "agents.runtime_catalog",
    ),
    ...(() => {
      const r = rotateOrgBlock(raw.rotate);
      return { rotate: r.settings, rotateOrg: r.org };
    })(),
  };
  out.helpers = helpersBlock(raw.helpers);
  if (raw.sandbox !== undefined)
    throw new Error(SANDBOX_IN_USER_YML("agents.sandbox"));
  if (raw.os_login !== undefined)
    throw new Error(SANDBOX_IN_USER_YML("agents.os_login"));
  out.sandbox = true;
  const gitBlock = isGitSettings(raw.git) ? raw.git : undefined;
  out.git = gitSigningBlock(gitBlock);
  if (!out.git) delete out.git;
  out.uploads = uploadsBlock(raw.uploads);
  out.files = filesBlock(raw.files);
  out.subagents = subagentsBlock(raw.subagents, raw.claude_ai_connectors);
  const turnMb = raw.turn_read_max_mb;
  if (turnMb !== undefined && turnMb !== null) {
    if (
      typeof turnMb !== "number" ||
      !Number.isFinite(turnMb) ||
      turnMb <= 0 ||
      turnMb > 4096
    )
      throw new Error(
        `agents.turn_read_max_mb: must be a number of MB, above 0 and at most 4096 (got ${JSON.stringify(turnMb)})`,
      );
    out.turnReadMaxBytes = Math.round(turnMb * 1024 * 1024);
  }
  for (const [key, field, zeroOk] of AGENT_MINUTE_KEYS) {
    const v = (raw as Record<string, unknown>)[key];
    if (v === undefined || v === null) continue;
    if (
      typeof v !== "number" ||
      !Number.isFinite(v) ||
      (zeroOk ? v < 0 : v <= 0)
    )
      throw new Error(
        `agents.${key}: minutes, ${zeroOk ? "0 or more" : "above 0"} (got ${JSON.stringify(v)})`,
      );
    out[field] = Math.round(v * 60_000);
  }
  const dh = (raw as { draft_hold_max_minutes?: unknown })
    .draft_hold_max_minutes;
  out.draftHoldMaxMs = DRAFT_HOLD_MAX_MINUTES_DEFAULT * 60_000;
  if (dh !== undefined && dh !== null) {
    if (
      typeof dh !== "number" ||
      !Number.isFinite(dh) ||
      dh < DRAFT_HOLD_MAX_MINUTES.min ||
      dh > DRAFT_HOLD_MAX_MINUTES.max
    )
      throw new Error(
        `agents.draft_hold_max_minutes: minutes, ${DRAFT_HOLD_MAX_MINUTES.min} to ${DRAFT_HOLD_MAX_MINUTES.max} (got ${JSON.stringify(dh)})`,
      );
    out.draftHoldMaxMs = Math.round(dh * 60_000);
  }
  const exitedMin = raw.exited_shell_minutes;
  if (exitedMin !== undefined && exitedMin !== null) {
    if (
      typeof exitedMin !== "number" ||
      !Number.isFinite(exitedMin) ||
      exitedMin < 0
    )
      throw new Error(
        `agents.exited_shell_minutes: must be a number of minutes, 0 or more (0: never) (got ${JSON.stringify(exitedMin)})`,
      );
    out.exitedShellMinutes = exitedMin;
  }
  for (const k of [
    "env_hold",
    "env_allow",
    "env_allow_agents",
    "env_guard",
    "env_hold_existing",
  ])
    if ((raw as Record<string, unknown>)[k] !== undefined)
      throw new Error(
        `agents.${k}: set it in config/local/user.yml, never in the distribution's config (an agent can edit a repo)`,
      );
  out.coach = checkCoachConfig(raw.coach);
  out.categories = checkCategoriesConfig(raw.categories);
  out.roles = checkRolesConfig(raw.roles, [
    ...DEN_CATEGORIES.map((c) => c.id),
    ...out.categories.map((c) => c.id),
  ]);
  const max = raw.max_concurrent;
  if (max !== undefined) {
    if (typeof max !== "number" || !Number.isInteger(max) || max < 1)
      throw new Error(
        `agents.max_concurrent: must be a whole number of at least 1 (got ${JSON.stringify(max)})`,
      );
    out.maxConcurrent = max;
  }
  const subMax = raw.max_subagents;
  if (subMax !== undefined && subMax !== null) {
    if (typeof subMax !== "number" || !Number.isInteger(subMax) || subMax < 1)
      throw new Error(
        `agents.max_subagents: must be a whole number of at least 1 (got ${JSON.stringify(subMax)})`,
      );
    out.maxSubagents = subMax;
  }
  Object.assign(out, agentSwitches(raw));
  const per = raw.max_per_project;
  if (per !== undefined) {
    if (typeof per !== "number" || !Number.isInteger(per) || per < 0)
      throw new Error(
        `agents.max_per_project: must be a whole number, 0 or more (0: no limit) (got ${JSON.stringify(per)})`,
      );
    out.maxPerProject = per;
  }
  const packs = raw.persona_packs;
  if (packs !== undefined && packs !== null) {
    if (!Array.isArray(packs))
      throw new Error(
        `agents.persona_packs: must be a list of paths (got ${JSON.stringify(packs)})`,
      );
    packs.forEach((p, i) => {
      const where = `agents.persona_packs[${i}]`;
      const dir = isMapping(p) ? p.path : p;
      if (typeof dir !== "string" || !dir.trim())
        throw new Error(
          `${where}: must be a non-empty path or { path, hooks, instructions } (got ${JSON.stringify(p)})`,
        );
      out.personaPacks.push(dir);
      out.packGuardrails!.push(
        isMapping(p) ? guardrailsBlock(p, where, true) : undefined,
      );
    });
  }
  for (const [id, block] of Object.entries(raw)) {
    if (AGENTS_RESERVED_KEYS.includes(id)) continue;
    if (id === "git" && isGitSettings(block)) continue;
    const where = `agents.${id}`;
    if (!AGENT_KEY_RE.test(id) || !isMapping(block))
      throw new Error(
        `${where}: unknown key (agents: takes max_concurrent, max_per_project, token_binding, persona_packs, runtime_catalog, default_pack, rotate, helpers, uploads, subagents, claude_ai_connectors, categories, roles, ` +
          `or an agent id mapping to { grants: [...] })`,
      );
    for (const k of Object.keys(block))
      if (k !== "grants" && k !== "sandbox")
        throw new Error(`${where}.${k}: unknown key (an agent takes grants)`);
    const grants = block.grants ?? [];
    if (!Array.isArray(grants))
      throw new Error(
        `${where}.grants: must be a list of project names (got ${JSON.stringify(grants)})`,
      );
    grants.forEach((g, i) => {
      if (typeof g !== "string" || !AGENT_KEY_RE.test(g))
        throw new Error(
          `${where}.grants[${i}]: ${JSON.stringify(g)} is not a project name`,
        );
    });
    if (block.sandbox !== undefined)
      throw new Error(SANDBOX_IN_USER_YML(`${where}.sandbox`));
    if (grants.length) (out.notReadFromOrg ??= []).push(`${where}.grants`);
  }
  return out;
}

export interface SessionsConfig {
  max_concurrent?: number;
  close_grace_seconds?: number;
  pty_close_seconds?: number;
  pty_warn_above?: number;
  pty_machine_warn_percent?: number;
  host_restart_wait_seconds?: number;
  host_restart_note?: boolean;
  host_restart_check_seconds?: number;
  size_claim_grace_seconds?: number;
  size_leave_grace_seconds?: number;
  io_ping_seconds?: number;
}

export const DEFAULT_SESSIONS_MAX_CONCURRENT = 8;
export const DEFAULT_SIZE_CLAIM_GRACE_SECONDS = 30;
export const DEFAULT_SIZE_LEAVE_GRACE_SECONDS = 3;
export const DEFAULT_IO_PING_SECONDS = 10;
export const DEFAULT_HOST_RESTART_WAIT_SECONDS = 900;
export const DEFAULT_HOST_RESTART_CHECK_SECONDS = 30;
export const DEFAULT_PTY_WARN_ABOVE = 400;
export const DEFAULT_PTY_MACHINE_WARN_PERCENT = 90;

export interface ResolvedSessionsConfig {
  maxConcurrent: number;
  closeGraceSeconds: number;
  ptyCloseSeconds: number;
  ptyWarnAbove: number;
  ptyMachineWarnPercent: number;
  hostRestartWaitSeconds: number;
  hostRestartNote: boolean;
  hostRestartCheckSeconds: number;
  sizeClaimGraceSeconds: number;
  sizeLeaveGraceSeconds: number;
  ioPingSeconds: number;
}

const SESSIONS_KEYS = [
  "max_concurrent",
  "close_grace_seconds",
  "pty_close_seconds",
  "pty_warn_above",
  "pty_machine_warn_percent",
  "host_restart_wait_seconds",
  "host_restart_note",
  "host_restart_check_seconds",
  "size_claim_grace_seconds",
  "size_leave_grace_seconds",
  "io_ping_seconds",
];

export function readSessionsConfig(
  config?: DenConfig,
  user?: UserConfig,
): ResolvedSessionsConfig {
  const c = config ?? readDenConfig();
  const u = user ?? (config ? {} : readUserConfigQuiet());
  const mine = isMapping(u.sessions) ? u.sessions : {};
  const theirs = c.sessions as unknown;
  const merged =
    theirs === undefined || isMapping(theirs)
      ? { ...(theirs ?? {}), ...mine }
      : theirs;
  return asConfigError(() =>
    parseSessionsConfig({ ...c, sessions: merged as SessionsConfig }),
  );
}

export const SESSIONS_SETTINGS_KEYS = [
  "max_concurrent",
  "close_grace_seconds",
  "pty_close_seconds",
  "pty_warn_above",
  "pty_machine_warn_percent",
  "size_claim_grace_seconds",
  "size_leave_grace_seconds",
  "io_ping_seconds",
] as const;

export function sessionsValueError(key: string, value: unknown): string | null {
  try {
    parseSessionsConfig({ sessions: { [key]: value } } as unknown as DenConfig);
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

function parseSessionsConfig(config: DenConfig): ResolvedSessionsConfig {
  const raw = (config.sessions ?? {}) as unknown;
  if (!isMapping(raw))
    throw new Error(`sessions: must be a mapping (got ${JSON.stringify(raw)})`);
  for (const k of Object.keys(raw))
    if (!SESSIONS_KEYS.includes(k))
      throw new Error(
        `sessions.${k}: unknown key (sessions: takes ${SESSIONS_KEYS.join(", ")})`, // words-ok: the config key is sessions:
      );
  const out: ResolvedSessionsConfig = {
    maxConcurrent: DEFAULT_SESSIONS_MAX_CONCURRENT,
    closeGraceSeconds: 5,
    ptyCloseSeconds: 0,
    ptyWarnAbove: DEFAULT_PTY_WARN_ABOVE,
    ptyMachineWarnPercent: DEFAULT_PTY_MACHINE_WARN_PERCENT,
    hostRestartWaitSeconds: DEFAULT_HOST_RESTART_WAIT_SECONDS,
    hostRestartNote: true,
    hostRestartCheckSeconds: DEFAULT_HOST_RESTART_CHECK_SECONDS,
    sizeClaimGraceSeconds: DEFAULT_SIZE_CLAIM_GRACE_SECONDS,
    sizeLeaveGraceSeconds: DEFAULT_SIZE_LEAVE_GRACE_SECONDS,
    ioPingSeconds: DEFAULT_IO_PING_SECONDS,
  };
  const check = raw.host_restart_check_seconds;
  if (check !== undefined) {
    if (
      typeof check !== "number" ||
      !Number.isFinite(check) ||
      check < 0 ||
      check > 3600
    )
      throw new Error(
        `sessions.host_restart_check_seconds: must be a number of seconds, 0 to 3600 (got ${JSON.stringify(check)})`,
      );
    out.hostRestartCheckSeconds = check;
  }
  const note = raw.host_restart_note;
  if (note !== undefined) {
    if (typeof note !== "boolean")
      throw new Error(
        `sessions.host_restart_note: must be true or false (got ${JSON.stringify(note)})`,
      );
    out.hostRestartNote = note;
  }
  const hostWait = raw.host_restart_wait_seconds;
  if (hostWait !== undefined) {
    if (
      typeof hostWait !== "number" ||
      !Number.isFinite(hostWait) ||
      hostWait < 0 ||
      hostWait > 86_400
    )
      throw new Error(
        `sessions.host_restart_wait_seconds: must be a number of seconds, 0 to 86400 (got ${JSON.stringify(hostWait)})`,
      );
    out.hostRestartWaitSeconds = hostWait;
  }
  const ptyClose = raw.pty_close_seconds;
  if (ptyClose !== undefined) {
    if (
      typeof ptyClose !== "number" ||
      !Number.isFinite(ptyClose) ||
      ptyClose < 0 ||
      ptyClose > 86_400
    )
      throw new Error(
        `sessions.pty_close_seconds: must be a number of seconds, 0 to 86400 (got ${JSON.stringify(ptyClose)})`,
      );
    out.ptyCloseSeconds = ptyClose;
  }
  const warn = raw.pty_warn_above;
  if (warn !== undefined) {
    if (typeof warn !== "number" || !Number.isInteger(warn) || warn < 1)
      throw new Error(
        `sessions.pty_warn_above: must be a whole number of at least 1 (got ${JSON.stringify(warn)})`,
      );
    out.ptyWarnAbove = warn;
  }
  const pct = raw.pty_machine_warn_percent;
  if (pct !== undefined) {
    if (
      typeof pct !== "number" ||
      !Number.isFinite(pct) ||
      pct <= 0 ||
      pct > 100
    )
      throw new Error(
        `sessions.pty_machine_warn_percent: must be a percent, above 0 and up to 100 (got ${JSON.stringify(pct)})`,
      );
    out.ptyMachineWarnPercent = pct;
  }
  const grace = raw.close_grace_seconds;
  if (grace !== undefined) {
    if (
      typeof grace !== "number" ||
      !Number.isFinite(grace) ||
      grace < 0 ||
      grace > 300
    )
      throw new Error(
        `sessions.close_grace_seconds: must be a number of seconds, 0 to 300 (got ${JSON.stringify(grace)})`,
      );
    out.closeGraceSeconds = grace;
  }
  const claim = raw.size_claim_grace_seconds;
  if (claim !== undefined) {
    if (
      typeof claim !== "number" ||
      !Number.isFinite(claim) ||
      claim < 0 ||
      claim > 3600
    )
      throw new Error(
        `sessions.size_claim_grace_seconds: must be a number of seconds, 0 to 3600 (got ${JSON.stringify(claim)})`,
      );
    out.sizeClaimGraceSeconds = claim;
  }
  const leave = raw.size_leave_grace_seconds;
  if (leave !== undefined) {
    if (
      typeof leave !== "number" ||
      !Number.isFinite(leave) ||
      leave < 0 ||
      leave > 300
    )
      throw new Error(
        `sessions.size_leave_grace_seconds: must be a number of seconds, 0 to 300 (got ${JSON.stringify(leave)})`,
      );
    out.sizeLeaveGraceSeconds = leave;
  }
  const ping = raw.io_ping_seconds;
  if (ping !== undefined) {
    if (
      typeof ping !== "number" ||
      !Number.isInteger(ping) ||
      ping < 1 ||
      ping > 300
    )
      throw new Error(
        `sessions.io_ping_seconds: must be a whole number of seconds, 1 to 300 (got ${JSON.stringify(ping)})`,
      );
    out.ioPingSeconds = ping;
  }
  const max = raw.max_concurrent;
  if (max !== undefined) {
    if (typeof max !== "number" || !Number.isInteger(max) || max < 1)
      throw new Error(
        `sessions.max_concurrent: must be a whole number of at least 1 (got ${JSON.stringify(max)})`,
      );
    out.maxConcurrent = max;
  }
  return out;
}


export interface WebConfig {
  port?: number;
  keep_alive_seconds?: number;
  service?: { label?: string; logs?: string };
}

export interface ResolvedWorkspaceBlueprint {
  name: string;
  repos: string[];
  branch: string;
  autostartOff: string[];
  focus: boolean;
  org?: string;
  stackNamespace?: string;
}

export interface WorkspaceBlueprints {
  shape: "none" | "single" | "multi";
  workspaces: ResolvedWorkspaceBlueprint[];
}

const BLUEPRINT_KEYS = [
  "branch",
  "repos",
  "autostart_off",
  "org",
  "stack_namespace",
];

export const STACK_NAMESPACE_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;

export function checkStackNamespace(
  key: string,
  v: unknown,
): string | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "string" || !STACK_NAMESPACE_RE.test(v))
    throw new Error(
      `${key} must be lowercase letters, digits and dashes (got ${JSON.stringify(v)})`,
    );
  return v;
}

function blueprintStrings(where: string, key: string, v: unknown): string[] {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.some((r) => typeof r !== "string" || !r.trim()))
    throw new Error(`${where}.${key} must be a list of repo names`);
  return v as string[];
}

function resolveBlueprint(
  where: string,
  name: string,
  raw: unknown,
  extraKeys: string[] | null,
): ResolvedWorkspaceBlueprint {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw))
    throw new Error(`${where} must be a map: { repos: [...] }`);
  const bp = raw as Record<string, unknown>;
  const known = [...BLUEPRINT_KEYS, ...(extraKeys ?? [])];
  for (const key of Object.keys(bp))
    if (extraKeys && !known.includes(key))
      throw new Error(
        `${where}: unknown key "${key}" (known: ${known.join(", ")})`,
      );
  const branch = bp.branch ?? "main";
  if (typeof branch !== "string" || !branch.trim())
    throw new Error(`${where}.branch must be a branch name`);
  if (bp.focus !== undefined && typeof bp.focus !== "boolean")
    throw new Error(`${where}.focus must be true or false`);
  if (bp.org !== undefined && (typeof bp.org !== "string" || !bp.org.trim()))
    throw new Error(`${where}.org must be an org id (a key of orgs:)`);
  const stackNamespace = checkStackNamespace(
    `${where}.stack_namespace`,
    bp.stack_namespace,
  );
  return {
    name,
    repos: blueprintStrings(where, "repos", bp.repos),
    branch,
    autostartOff: blueprintStrings(where, "autostart_off", bp.autostart_off),
    focus: bp.focus === true,
    ...(typeof bp.org === "string" ? { org: bp.org.trim() } : {}),
    ...(stackNamespace ? { stackNamespace } : {}),
  };
}

export function readBlueprintStackNamespaces(
  config: DenConfig = readDenConfig(),
): Record<string, string> {
  const out: Record<string, string> = {};
  const defaults: unknown = config.defaults;
  if (!defaults || typeof defaults !== "object" || Array.isArray(defaults))
    return out;
  const { workspace, workspaces } = defaults as Record<string, unknown>;
  const take = (where: string, name: string, raw: unknown) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
    const ns = checkStackNamespace(
      `${where}.stack_namespace`,
      (raw as Record<string, unknown>).stack_namespace,
    );
    if (ns) out[name] = ns;
  };
  if (
    workspaces &&
    typeof workspaces === "object" &&
    !Array.isArray(workspaces)
  )
    for (const [name, raw] of Object.entries(workspaces))
      take(`defaults.workspaces.${name}`, name, raw);
  else if (workspace != null) take("defaults.workspace", "default", workspace);
  return out;
}

export function readWorkspaceBlueprints(
  config: DenConfig = readDenConfig(),
): WorkspaceBlueprints {
  const none: WorkspaceBlueprints = { shape: "none", workspaces: [] };
  const defaults: unknown = config.defaults;
  if (defaults === undefined || defaults === null) return none;
  if (typeof defaults !== "object" || Array.isArray(defaults))
    throw new Error(`defaults in ${DEN_CONFIG_PATH} must be a map`);
  const { workspace, workspaces } = defaults as Record<string, unknown>;
  if (workspace != null && workspaces != null)
    throw new Error(
      `${DEN_CONFIG_PATH} sets both defaults.workspace and defaults.workspaces: ` +
        "use defaults.workspaces alone (name the default project `default` in it), " +
        "or defaults.workspace alone for a single default project",
    );
  if (workspaces != null) {
    if (typeof workspaces !== "object" || Array.isArray(workspaces))
      throw new Error(
        "defaults.workspaces must be a map: { <name>: { repos: [...], focus?: true } }",
      );
    const resolved = Object.entries(workspaces as Record<string, unknown>).map(
      ([name, raw]) => {
        if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name))
          throw new Error(
            `defaults.workspaces: "${name}" is not a valid project name (letters, digits, dots, dashes, underscores)`,
          );
        return resolveBlueprint(`defaults.workspaces.${name}`, name, raw, [
          "focus",
        ]);
      },
    );
    const focused = resolved.filter((b) => b.focus);
    if (focused.length > 1)
      throw new Error(
        `defaults.workspaces: only one project may set focus: true (got ${focused.map((b) => b.name).join(", ")})`,
      );
    return { shape: "multi", workspaces: resolved };
  }
  if (workspace != null)
    return {
      shape: "single",
      workspaces: [
        resolveBlueprint("defaults.workspace", "default", workspace, null),
      ],
    };
  return none;
}

export interface ResolvedWebService {
  label: string;
  logs: string;
}

const WEB_SERVICE_KEYS = ["label", "logs"];

export const WEB_KEEP_ALIVE_SECONDS_DEFAULT = 120;

export function readWebKeepAliveSeconds(
  config: DenConfig = readDenConfig(),
): number {
  const v: unknown = (
    config.web as { keep_alive_seconds?: unknown } | undefined
  )?.keep_alive_seconds;
  if (v === undefined || v === null) return WEB_KEEP_ALIVE_SECONDS_DEFAULT;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 1 || v > 3600)
    throw new Error(
      `web.keep_alive_seconds: seconds, 1 to 3600 (got ${JSON.stringify(v)})`,
    );
  return v;
}

export function readWebServiceConfig(
  config: DenConfig = readDenConfig(),
  distRoot: string = ROOT,
  home: string = os.homedir(),
): ResolvedWebService {
  const name = path.basename(distRoot);
  const raw: unknown = config.web?.service;
  if (
    raw !== undefined &&
    (raw === null || typeof raw !== "object" || Array.isArray(raw))
  )
    throw new Error("web.service must be a map: { label, logs }");
  const svc = (raw ?? {}) as Record<string, unknown>;
  for (const key of Object.keys(svc))
    if (!WEB_SERVICE_KEYS.includes(key))
      throw new Error(
        `web.service: unknown key "${key}" (known: ${WEB_SERVICE_KEYS.join(", ")})`,
      );
  const label = svc.label ?? `local.${name}.web`;
  if (typeof label !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(label))
    throw new Error(
      `web.service.label must be letters, digits, dots, dashes and underscores, got "${String(label)}"`,
    );
  const logs = svc.logs ?? path.join(home, "Library", "Logs", name);
  if (typeof logs !== "string" || !logs.trim())
    throw new Error(
      `web.service.logs must be a directory path, got "${String(logs)}"`,
    );
  const expanded = logs.startsWith("~/")
    ? path.join(home, logs.slice(2))
    : logs;
  return {
    label,
    logs: path.isAbsolute(expanded) ? expanded : path.join(distRoot, expanded),
  };
}


export const DEFAULT_RELEASE_CONFIG: ReleaseConfig = {
  deploy: false,
  environments: [],
  staggerSeconds: 20,
  pollSeconds: 15,
  repos: [],
};

function mergeReleaseLayer(
  base: ReleaseConfig,
  layer?: Partial<ReleaseConfig> | null,
): ReleaseConfig {
  const merged: ReleaseConfig = {
    deploy: base.deploy,
    org: layer?.org ?? base.org,
    environments:
      Array.isArray(layer?.environments) && layer.environments.length
        ? layer.environments
        : base.environments,
    staggerSeconds:
      typeof layer?.staggerSeconds === "number"
        ? layer.staggerSeconds
        : base.staggerSeconds,
    pollSeconds:
      typeof layer?.pollSeconds === "number"
        ? layer.pollSeconds
        : base.pollSeconds,
    repos: base.repos.map((r) => ({ ...r })),
    ...(base.profiles || layer?.profiles
      ? { profiles: { ...base.profiles, ...layer?.profiles } }
      : {}),
  };

  if (Array.isArray(layer?.repos)) {
    const patches = layer.repos as Array<
      Partial<ReleaseRepo> & { name: string }
    >;
    const byName = new Map(merged.repos.map((r) => [r.name, r]));
    for (const patch of patches) {
      if (!patch?.name) continue;
      const existing = byName.get(patch.name);
      if (existing) Object.assign(existing, patch);
      else byName.set(patch.name, { workflow: "cd.yml", wave: 0, ...patch });
    }
    merged.repos = [...byName.values()];
  }
  return merged;
}

export function readReleaseConfig(): ReleaseConfig {
  const den = readDenConfig();
  let cfg = mergeReleaseLayer(DEFAULT_RELEASE_CONFIG, den.release);
  cfg.deploy = den.release?.deploy === true;
  cfg = mergeReleaseLayer(cfg, readUserConfig().release);
  if (!cfg.org) cfg.org = den.github_org;
  return cfg;
}

export function readExplicitReleaseOrg(): string | undefined {
  const den = mergeReleaseLayer(
    DEFAULT_RELEASE_CONFIG,
    readDenConfig().release,
  );
  const org = mergeReleaseLayer(den, readUserConfig().release).org;
  return typeof org === "string" && org.trim() ? org.trim() : undefined;
}

export function releaseOwnerFor(opts: {
  explicitOrg?: string;
  catalogOwner?: string;
  githubOrg?: string;
}): string {
  return (
    opts.explicitOrg?.trim() ||
    opts.catalogOwner?.trim() ||
    opts.githubOrg?.trim() ||
    ""
  );
}

export function writeUserReleaseConfig(release: Partial<ReleaseConfig>): void {
  const { deploy: _ignored, ...rest } = release;
  void _ignored;
  mergeUserConfig({ release: rest });
}
