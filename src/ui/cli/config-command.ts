import {
  SOCKET_KEY,
  patchSocketRoute,
  socketRouteOn,
} from "../../outbox/socket-switch.js";
import chalk from "chalk";
import {
  SERVER_KEY,
  edgeServerMode,
  patchEdgeServer,
} from "../../edge/server-mode.js";
import { getDistRoot } from "../../shared/paths.js";
import * as yaml from "yaml";
import {
  mergeUserConfig,
  readDenConfig,
  readSessionsConfig,
  readUserConfig,
  SESSIONS_SETTINGS_KEYS,
  AGENTS_SETTINGS_KEYS,
  agentsLimitInForce,
  limitInForce,
  type LimitSource,
  writeUserConfig,
  readInstallMode,
  type DenConfig,
  type ResolvedSessionsConfig,
  type UserConfig,
} from "../../shared/den-config.js";
import { patchCliRows } from "../../shared/settings-cli-rows.js";
import { personSetCaps } from "./setting-change.js";
import {
  isSkillPackKey,
  patchSkillPackKey,
  skillPackKeyNames,
  skillPacksFacts,
  skillPacksSummary,
  skillPackValue,
} from "../../projects/config-skill-packs.js";

function setSkillPackKey(name: string, value: unknown): void {
  const user = structuredClone(readUserConfig()) as Record<string, unknown>;
  patchSkillPackKey(user, name, value, readDenConfigOrEmpty());
  writeUserConfig(user as UserConfig);
}

function readDenConfigOrEmpty(): DenConfig {
  try {
    return readDenConfig();
  } catch {
    return {} as DenConfig;
  }
}
import { hubGroupsMode, patchHubGroups } from "../../hub-link/hub.js";
import {
  deliveryMaxQueueDays,
  newTextVersionsMode,
  patchHubDeliveryMaxQueueDays,
  patchHubNewTextVersions,
} from "../../hub-link/hub-loop.js";
import { patchAlerts } from "../../notifications/alerts.js";
import { testInstallByHandRefusal } from "../../test-installs/fixture-person.js";

const TEST_INSTALL_KEYS = new Set(["web.test_install", "test_install"]);

import { product } from "../../shared/product.js";
import { DEFAULT_PORT } from "../../shared/constants.js";
import { readWebPort } from "../../edge/config.js";
import { cliAuthHeaders } from "../../sign-in/web-secret.js";
import { denWebBase } from "../../edge/web-dial.js";
type ConfigKey = keyof UserConfig;

const KEY_ALIASES: Record<string, ConfigKey> = {
  tabs: "cli_tabs",
  cli_tabs: "cli_tabs",
  "local-dev": "local_dev",
  local_dev: "local_dev",
  editor: "editor",
  terminal: "terminal",
  editor_overrides: "editor_overrides",
  log_window_lines: "log_window_lines",
  log_window: "log_window_lines",
  install_mode: "install_mode",
};

export const DOTTED: Record<string, [field: string, limit: string]> = {
  "panes.reconnect_seconds": ["panes_reconnect", "seconds"],
  "panes.reconnect_max_seconds": ["panes_reconnect", "max_seconds"],
  "panes.reconnect_max_failures": ["panes_reconnect", "max_failures"],
  "panes.reconnect_window_seconds": ["panes_reconnect", "window_seconds"],
  "panes.connect_timeout_seconds": [
    "panes_reconnect",
    "connect_timeout_seconds",
  ],
  "web.crash_loop_restarts": ["crash_loop", "restarts"],
  "web.crash_loop_minutes": ["crash_loop", "minutes"],
  "web.crash_loop_max_wait_seconds": ["crash_loop", "max_wait_seconds"],
  "web.bridge_listen": ["web_bridge", "listen"],
  "web.bridge_probe_seconds": ["web_bridge", "probe_seconds"],
  "web.owner_name_timeout_seconds": [
    "web_github",
    "owner_name_timeout_seconds",
  ],
  "github.watch_interval_seconds": ["github", "watch_interval_seconds"],
  "github.watch_max_interval_seconds": ["github", "watch_max_interval_seconds"],
  "github.api_budget_floor": ["github", "api_budget_floor"],
  "github.watches_max": ["github", "watches_max"],
  "github.watch_stale_minutes": ["github", "watch_stale_minutes"],
  "github.watch_max_open_hours": ["github", "watch_max_open_hours"],
  "github.rerun_look_minutes": ["github", "rerun_look_minutes"],
  "github.watch_retell_minutes": ["github", "watch_retell_minutes"],
  "github.watch_retell_tries": ["github", "watch_retell_tries"],
  "web.ready_probe_seconds": ["web_ready", "probe_seconds"],
  "web.start_wait_seconds": ["web_ready", "start_seconds"],
  "web.tools_probe_seconds": ["web_ready", "tools_probe_seconds"],
  "web.pair_requests_per_minute": ["web_pairing", "requests_per_minute"],
  "web.approve_attempts": ["web_pairing", "approve_attempts"],
  "web.approve_window_seconds": ["web_pairing", "approve_window_seconds"],
  "web.agent_view": ["web_agent_view", "on"],
  "web.agent_view_minutes": ["web_agent_view", "minutes"],
  "web.local_reads_need_proof": ["web_local_reads", "need_proof"],
  "web.sessions_lock_wait_ms": ["web_sessions", "lock_wait_ms"],
  "agents_list.host_timeout_seconds": ["agents_list", "host_timeout_seconds"],
  "agents.shell_path_timeout_seconds": ["agents_shell", "path_timeout_seconds"],
  "agents.draft_hold_max_minutes": ["agents_draft", "hold_max_minutes"],
  "agents.resume.batch": ["agents_resume", "batch"],
  "agents.resume.gap_seconds": ["agents_resume", "gap_seconds"],
  "agents.resume.load_ceiling": ["agents_resume", "load_ceiling"],
  "agents.resume.max_wait_seconds": ["agents_resume", "max_wait_seconds"],
  "agents.issue_writes": ["agent_issue_writes", "roles"],
  "agents.issue_writes_per_hour": ["agent_issue_writes", "per_hour"],
  "agents.issue_writes_visibility_minutes": [
    "agent_issue_writes",
    "visibility_minutes",
  ],
  "agents.issue_writes_public": ["agent_issue_writes", "public"],
  "agents_list.refresh_timeout_seconds": [
    "agents_list",
    "refresh_timeout_seconds",
  ],
  "reports.screenshot_keep_days": ["reports", "screenshot_keep_days"],
  "reports.screenshot_max_mb": ["reports", "screenshot_max_mb"],
  "reports.hub_screenshot_max_mb": ["reports", "hub_screenshot_max_mb"],
  "server_log.max_mb": ["server_log", "max_mb"],
  "server_log.slow_request_ms": ["server_log", "slow_request_ms"],
  "server_log.event_loop_lag_ms": ["server_log", "event_loop_lag_ms"],
  "reports.hub_timeout_seconds": ["reports", "hub_timeout_seconds"],
  "agent_context.compaction_loop_count": [
    "agent_context",
    "compaction_loop_count",
  ],
  "agent_context.compaction_loop_minutes": [
    "agent_context",
    "compaction_loop_minutes",
  ],
  "agent_context.instruction_share_percent": [
    "agent_context",
    "instruction_share_percent",
  ],
  "agent_context.context_tokens": ["agent_context", "context_tokens"],
  "agent_context.pause_after_loop": ["agent_context", "pause_after_loop"],
  "alerts.push_timeout_seconds": ["alerts", "push_timeout_seconds"],
  "alerts.tab_first_seconds": ["alerts", "tab_first_seconds"],
  "alerts.max_streams": ["alerts", "max_streams"],
  "alerts.push_ttl_seconds": ["alerts", "push_ttl_seconds"],
  "feedback.visibility_cache_hours": ["feedback", "visibility_cache_hours"],
  "feedback.visibility_timeout_seconds": [
    "feedback",
    "visibility_timeout_seconds",
  ],
  "feedback.visibility_retry_seconds": ["feedback", "visibility_retry_seconds"],
  "web.address_check_timeout_seconds": ["address_check", "timeout_seconds"],
  "web.address_check_retries": ["address_check", "retries"],
  "web.address_check_cache_seconds": ["address_check", "cache_seconds"],
  "web.address_check_drop_after": ["address_check", "drop_after"],
  "web.address_unknown_keep_seconds": ["address_check", "unknown_keep_seconds"],
  "web.menu_load_timeout_ms": ["menu_load", "timeout_ms"],
  "process_lookup.first_seconds": ["process_lookup", "first_seconds"],
  "process_lookup.retry_seconds": ["process_lookup", "retry_seconds"],
  "agent_hooks.timeout_seconds": ["agent_hooks", "timeout_seconds"],
  "agent_hooks.retries": ["agent_hooks", "retries"],
  "agent_hooks.backoff_seconds": ["agent_hooks", "backoff_seconds"],
  ...Object.fromEntries(
    SESSIONS_SETTINGS_KEYS.map((k) => [`sessions.${k}`, ["sessions", k]]),
  ),
  ...Object.fromEntries(
    AGENTS_SETTINGS_KEYS.map((k) => [`agents.${k}`, ["agents_limits", k]]),
  ),
  "held_writes.wait_minutes": ["held_writes", "wait_minutes"],
  "health_poll.visible_seconds": ["health_poll", "visible_seconds"],
  "health_poll.hidden_seconds": ["health_poll", "hidden_seconds"],
  "git_reads.at_once": ["git_reads", "at_once"],
};

function sessionsValue(name: string): number | undefined {
  const [field, limit] = DOTTED[name] ?? [];
  if (field !== "sessions" || !limit) return undefined;
  const camel = limit.replace(/_(\w)/g, (_, c: string) => c.toUpperCase());
  return readSessionsConfig()[camel as keyof ResolvedSessionsConfig] as number;
}

const SOURCE_WORDS: Readonly<Record<LimitSource, string>> = {
  "user.yml": "from user.yml",
  "den.yml": "from den.yml",
  default: "Den's default",
};

function agentsLimitValue(name: string): unknown {
  const [field, limit] = DOTTED[name] ?? [];
  if (field !== "agents_limits" || !limit) return undefined;
  return agentsLimitInForce(limit);
}

const DOTTED_SWITCH: Record<string, string> = {
  "agents.keep_running_after_logout": "keep_running_after_logout",
  "agents.accept_den_asks": "accept_den_asks",
  "services.restore_on_boot": "restore_services_on_boot",
  "services.login_env": "command_login_env",
  "services.login_env_skip": "command_login_env_skip",
};

const HUB_DAYS = "hub.delivery_max_queue_days";
const HUB_NEW_TEXT = "hub.new_text_versions";

const HUB_GROUPS: Record<string, "mode" | "cache_seconds"> = {
  "hub.groups": "mode",
  "hub.groups_cache_seconds": "cache_seconds",
};

export function configKeyNames(): string[] {
  return [
    ...Object.keys(KEY_ALIASES),
    ...Object.keys(DOTTED),
    ...Object.keys(DOTTED_SWITCH),
    ...Object.keys(HUB_GROUPS),
    HUB_DAYS,
    HUB_NEW_TEXT,
    SOCKET_KEY,
    SERVER_KEY,
    ...skillPackKeyNames(),
  ];
}

function hubGroupsValue(name: string): string | undefined {
  if (name === HUB_DAYS) return String(deliveryMaxQueueDays(readUserConfig()));
  if (name === HUB_NEW_TEXT) return newTextVersionsMode(readUserConfig());
  if (name === SOCKET_KEY) return String(socketRouteOn(readUserConfig()));
  if (name === SERVER_KEY) return edgeServerMode(getDistRoot());
  const field = HUB_GROUPS[name];
  if (!field) return undefined;
  const hubOf = (c: unknown) =>
    ((c as { hub?: Record<string, unknown> } | null)?.hub ?? {}) as Record<
      string,
      unknown
    >;
  const user = hubOf(readUserConfig());
  let org: Record<string, unknown> = {};
  try {
    org = hubOf(readDenConfig());
  } catch {
    /* empty */
  }
  if (field === "mode") {
    const v = user.groups !== undefined ? user.groups : org.groups;
    return hubGroupsMode(v) ?? String(v);
  }
  const v = user.groups_cache_seconds ?? org.groups_cache_seconds ?? 30;
  return String(v);
}

export function patchConfigKey(
  user: Record<string, unknown>,
  name: string,
  value: unknown,
): { ok: true } | { ok: false; error: string; unknown?: true } {
  if (TEST_INSTALL_KEYS.has(name))
    return { ok: false, error: testInstallByHandRefusal(product().configFile) };
  if (name === HUB_DAYS) return patchHubDeliveryMaxQueueDays(user, value);
  if (name === HUB_NEW_TEXT) return patchHubNewTextVersions(user, value);
  if (name === SOCKET_KEY) return patchSocketRoute(user, value);
  if (name === SERVER_KEY) return patchEdgeServer(user, value);
  if (HUB_GROUPS[name])
    return patchHubGroups(user, { [HUB_GROUPS[name]]: value });
  if (isSkillPackKey(name))
    try {
      patchSkillPackKey(user, name, value, readDenConfigOrEmpty());
      return { ok: true };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  if (DOTTED_SWITCH[name])
    return patchCliRows(user, { [DOTTED_SWITCH[name]]: value }, { cli: true });
  if (DOTTED[name]) {
    const [field, limit] = DOTTED[name];
    return field === "alerts"
      ? patchAlerts(user as UserConfig, { [limit]: value })
      : patchCliRows(user, { [field]: { [limit]: value } }, { cli: true });
  }
  return { ok: false, unknown: true, error: `unknown setting ${name}` };
}

function setDotted(name: string, value: unknown): void {
  const user = readUserConfig() as Record<string, unknown>;
  const r = patchConfigKey(user, name, value);
  if (!r.ok) throw new Error(r.error);
  writeUserConfig(user as UserConfig);
}

function canonicalKey(input: string): ConfigKey {
  const key = KEY_ALIASES[input];
  if (!key) {
    throw new Error(
      `Unknown config key "${input}". Known keys: ${configKeyNames().join(", ")}`,
    );
  }
  return key;
}

function parseValue(raw: string): unknown {
  const parsed = yaml.parse(raw);
  return parsed === null ? "" : parsed;
}

export type ConfigApi = (
  method: "GET" | "POST",
  path: string,
  body?: unknown,
) => Promise<{ status: number; data: Record<string, unknown> }>;

export const httpApi: ConfigApi = async (method, p, body) => {
  let port: number;
  try {
    port = readWebPort();
  } catch {
    port = DEFAULT_PORT;
  }
  const r = await fetch(`${denWebBase(port)}${p}`, {
    method,
    headers: { "content-type": "application/json", ...cliAuthHeaders() },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(60_000),
  });
  const data = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: r.status, data };
};

export async function proposeSetting(
  args: string[],
  api: ConfigApi = httpApi,
  out: (s: string) => void = (s) => process.stdout.write(s),
): Promise<number> {
  const cli = product().cli;
  const usage = `Usage: ${cli} config propose <key>=<value> --reason "<why>" (null puts Den's default back)`;
  const at = args.indexOf("--reason");
  const reason = at >= 0 ? args[at + 1] : undefined;
  const rest = at >= 0 ? args.filter((_, i) => i !== at && i !== at + 1) : args;
  const assignment = rest[0] ?? "";
  const eq = assignment.indexOf("=");
  if (eq <= 0 || rest.length !== 1 || !reason?.trim()) {
    out(`${usage}\n`);
    return 2;
  }
  const key = assignment.slice(0, eq);
  const raw = assignment.slice(eq + 1);
  let value: unknown;
  try {
    value = yaml.parse(raw);
  } catch {
    value = raw;
  }
  const r = await api("POST", "/api/approvals", {
    action: "setting_change",
    args: { key, value: value ?? null, reason },
  });
  const d = r.data;
  if (r.status !== 200 && r.status !== 202) {
    out(`✗ ${String(d.error ?? `Den answered ${r.status}`)}\n`);
    return 1;
  }
  const result = (d.result ?? {}) as Record<string, unknown>;
  if (d.state === "done" && result.ok === false) {
    out(`✗ ${String(result.error ?? "it failed")}\n`);
    return 1;
  }
  if (d.state === "done") {
    out(`✓ ${String(result.note ?? `${key} is set`)}\n`);
    return 0;
  }
  out(
    `Waiting for the person's Allow in Den (request ${String(d.id ?? "")}). Check it with the MCP tool approval_check.\n`,
  );
  return 0;
}

function printSkillPacks(json: boolean): void {
  const user = readUserConfig();
  const den = readDenConfigOrEmpty();
  if (json) console.log(JSON.stringify(skillPacksFacts(user, den)));
  else for (const l of skillPacksSummary(user, den)) console.log(l);
}

export async function cmdConfig(args: string[]): Promise<void> {
  if (args[0] === "propose") {
    process.exitCode = await proposeSetting(args.slice(1));
    return;
  }
  if (args.length === 0) {
    const current = readUserConfig();
    const output = yaml.stringify(current).trim();
    console.log(output || "{}");
    return;
  }

  if (args[0] === "rm") {
    const keyArg = args[1];
    if (!keyArg) throw new Error(`Usage: ${product().cli} config rm <key>`);
    if (TEST_INSTALL_KEYS.has(keyArg))
      throw new Error(testInstallByHandRefusal(product().configFile));
    if (isSkillPackKey(keyArg)) {
      setSkillPackKey(keyArg, null);
      console.log(chalk.green(`  ✓ Removed ${keyArg}`));
      return;
    }
    if (DOTTED_SWITCH[keyArg]) {
      setDotted(keyArg, null);
      console.log(chalk.green(`  ✓ Removed ${keyArg}`));
      return;
    }
    if (DOTTED[keyArg]) {
      setDotted(keyArg, null);
      console.log(chalk.green(`  ✓ Removed ${keyArg}`));
      return;
    }
    if (
      HUB_GROUPS[keyArg] ||
      keyArg === HUB_DAYS ||
      keyArg === HUB_NEW_TEXT ||
      keyArg === SERVER_KEY
    ) {
      setDotted(keyArg, null);
      console.log(chalk.green(`  ✓ Removed ${keyArg}`));
      return;
    }
    const key = canonicalKey(keyArg);
    mergeUserConfig({ [key]: undefined });
    console.log(chalk.green(`  ✓ Removed ${key}`));
    return;
  }

  const assignment = args[0];
  const eq = assignment.indexOf("=");
  if (assignment === "skill_packs")
    return printSkillPacks(args[1] === "--json");
  if (eq < 0 && isSkillPackKey(assignment)) {
    const v = skillPackValue(
      assignment,
      readUserConfig(),
      readDenConfigOrEmpty(),
    );
    console.error(chalk.dim(`  (${SOURCE_WORDS[v.from]})`));
    console.log(v.value);
    return;
  }
  if (eq > 0 && isSkillPackKey(assignment.slice(0, eq))) {
    const name = assignment.slice(0, eq);
    setSkillPackKey(name, parseValue(assignment.slice(eq + 1)));
    console.log(chalk.green(`  ✓ Set ${name}`));
    return;
  }
  const inForce =
    eq < 0
      ? limitInForce(assignment, readUserConfig(), readDenConfigOrEmpty())
      : undefined;
  if (inForce) {
    console.error(chalk.dim(`  (${SOURCE_WORDS[inForce.from]})`));
    console.log(String(inForce.value));
    return;
  }
  const effective =
    eq < 0
      ? (sessionsValue(assignment) ?? agentsLimitValue(assignment))
      : undefined;
  if (effective !== undefined) {
    console.log(String(effective));
    return;
  }
  const groupsNow = eq < 0 ? hubGroupsValue(assignment) : undefined;
  if (groupsNow !== undefined) {
    console.log(groupsNow);
    return;
  }
  if (eq <= 0) {
    throw new Error(
      `Usage: ${product().cli} config <key>=<value> or ${product().cli} config rm <key>`,
    );
  }

  const name = assignment.slice(0, eq);
  if (TEST_INSTALL_KEYS.has(name))
    throw new Error(testInstallByHandRefusal(product().configFile));
  if (DOTTED_SWITCH[name]) {
    setDotted(name, parseValue(assignment.slice(eq + 1)));
    console.log(chalk.green(`  ✓ Set ${name}`));
    return;
  }
  if (DOTTED[name]) {
    setDotted(name, parseValue(assignment.slice(eq + 1)));
    console.log(chalk.green(`  ✓ Set ${name}`));
    return;
  }
  if (
    HUB_GROUPS[name] ||
    name === HUB_DAYS ||
    name === HUB_NEW_TEXT ||
    name === SERVER_KEY
  ) {
    setDotted(name, parseValue(assignment.slice(eq + 1)));
    console.log(chalk.green(`  ✓ Set ${name}`));
    return;
  }
  const key = canonicalKey(name);
  const value = parseValue(assignment.slice(eq + 1));
  if (key === "install_mode" && value !== "personal" && value !== "strict")
    throw new Error("install_mode is personal or strict");
  if (key === "install_mode" && value !== "strict") {
    let den: DenConfig["install_mode"] = "strict";
    try {
      den = readDenConfig().install_mode;
    } catch {
      /* empty */
    }
    if (readInstallMode({}, { install_mode: den }) === "strict")
      throw new Error(
        "The distribution's den.yml sets install_mode: strict, and a person can't loosen it.",
      );
  }
  const was = readUserConfig();
  mergeUserConfig({ [key]: value } as Partial<UserConfig>);
  const now = readUserConfig();
  const had = JSON.stringify(now.setting_baselines);
  personSetCaps(was, now, readDenConfigOrEmpty());
  if (JSON.stringify(now.setting_baselines) !== had) writeUserConfig(now);
  console.log(chalk.green(`  ✓ Set ${key}`));
}
