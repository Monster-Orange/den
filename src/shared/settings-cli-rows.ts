import { CONTEXT_WATCH_KEYS } from "./agents/context-watch.js";
import {
  SHOT_KEEP_DAYS_MAX,
  SHOT_KEEP_DAYS_MIN,
  SHOT_LIMITS,
} from "../reports/report-shots.js";
import {
  AGENT_VIEW_RANGE,
  SESSIONS_LOCK_WAIT_RANGE,
  PAIR_LIMITS,
  WEB_WAIT_RANGE,
} from "../sign-in/web-session.js";
import { VISIBILITY_LIMITS } from "../reports/report-store.js";
import {
  AGENTS_RESUME_LIMITS,
  HELD_WAIT_MINUTES,
  SESSIONS_SETTINGS_KEYS,
  DRAFT_HOLD_MAX_MINUTES,
  SHELL_PATH_TIMEOUT,
  sessionsValueError,
  AGENTS_SETTINGS_KEYS,
  agentsLimitValueError,
  type UserConfig,
} from "./den-config.js";
import { HEALTH_POLL } from "../projects/health-poll.js";
import { MENU_LOAD } from "./menu-load.js";
import { GIT_READS } from "./git-reads.js";
import {
  ISSUE_WRITES_PER_HOUR,
  ISSUE_WRITES_VISIBILITY_MINUTES,
} from "../github/issue-write.js";
import { ADDRESS_CHECK_LIMITS } from "../edge/address-check.js";
import { LOOKUP_LIMITS } from "./proc-lookup.js";
import { HOOK_CALL_LIMITS } from "./agents/guardrails/hook-call.js";
import { GITHUB_WATCH_LIMITS } from "../github/watch/settings.js";
import { SERVER_LOG_LIMITS } from "../logs-audit/server-log-file.js";

export const PERSON_ONLY_SETTINGS = [
  "agents_default_mode",
  "skill_packs",
  "local_dev",
  "cli_tabs",
  "log_window_lines",
  "panes_reconnect",
  "crash_loop",
  "web_bridge",
  "web_github",
  "web_ready",
  "web_pairing",
  "web_agent_view",
  "web_sessions",
  "gate_slots",
  "agents_list",
  "agents_limits",
  "reports",
  "server_log",
  "agents_shell",
  "agents_draft",
  "agents_resume",
  "agent_issue_writes",
  "agent_context",
  "hub_allow_tools",
  "hub_delivery_loop",
  "hub_groups",
  "hub_url",
  "editor",
  "terminal",
  "editor_overrides",
  "shell",
  "editor_open",
  "machine_name",
  "agents_git_name",
  "agents_git_email",
  "server_agent_self_update",
  "server_agent_pin_commit",
  "keep_running_after_logout",
  "restore_services_on_boot",
  "command_login_env",
  "command_login_env_skip",
  "embed",
  "alerts",
  "feedback",
  "address_check",
  "process_lookup",
  "agent_hooks",
  "sessions",
  "agents_limits",
  "github",
  "approvals_policy",
  "approvals_watch",
  "approvals_critical",
  "approvals_settings",
  "install_mode",
  "held_writes",
  "health_poll",
  "menu_load",
  "git_reads",
] as const;

export const FIXTURE_PAGE_SETTINGS: readonly string[] = ["shell"];

interface Limit {
  key: string;
  min: number;
  max: number;
  int: boolean;
}

const PANES: Record<string, Limit> = {
  seconds: { key: "reconnect_seconds", min: 0.1, max: 3600, int: false },
  max_seconds: {
    key: "reconnect_max_seconds",
    min: 0.1,
    max: 3600,
    int: false,
  },
  max_failures: {
    key: "reconnect_max_failures",
    min: 1,
    max: 10_000,
    int: true,
  },
  window_seconds: {
    key: "reconnect_window_seconds",
    min: 1,
    max: 86_400,
    int: false,
  },
  connect_timeout_seconds: {
    key: "connect_timeout_seconds",
    min: 1,
    max: 600,
    int: false,
  },
};

const CRASH: Record<string, Limit> = {
  restarts: { key: "crash_loop_restarts", min: 1, max: 1000, int: true },
  minutes: { key: "crash_loop_minutes", min: 1, max: 10_080, int: true },
  max_wait_seconds: {
    key: "crash_loop_max_wait_seconds",
    min: 0,
    max: 86_400,
    int: true,
  },
};

const BRIDGE: Record<string, Limit> = {
  probe_seconds: { key: "bridge_probe_seconds", min: 1, max: 600, int: false },
};

const REPORTS: Record<string, Limit> = {
  screenshot_keep_days: {
    key: "screenshot_keep_days",
    min: SHOT_KEEP_DAYS_MIN,
    max: SHOT_KEEP_DAYS_MAX,
    int: true,
  },
  screenshot_max_mb: {
    key: "screenshot_max_mb",
    min: SHOT_LIMITS.screenshot_max_mb.min,
    max: SHOT_LIMITS.screenshot_max_mb.max,
    int: false,
  },
  hub_screenshot_max_mb: {
    key: "hub_screenshot_max_mb",
    min: SHOT_LIMITS.hub_screenshot_max_mb.min,
    max: SHOT_LIMITS.hub_screenshot_max_mb.max,
    int: false,
  },
  hub_timeout_seconds: {
    key: "hub_timeout_seconds",
    min: SHOT_LIMITS.hub_timeout_seconds.min,
    max: SHOT_LIMITS.hub_timeout_seconds.max,
    int: false,
  },
};

const SERVER_LOG: Record<string, Limit> = {
  max_mb: {
    key: "max_mb",
    min: SERVER_LOG_LIMITS.max_mb.min,
    max: SERVER_LOG_LIMITS.max_mb.max,
    int: false,
  },
  slow_request_ms: {
    key: "slow_request_ms",
    min: SERVER_LOG_LIMITS.slow_request_ms.min,
    max: SERVER_LOG_LIMITS.slow_request_ms.max,
    int: true,
  },
  event_loop_lag_ms: {
    key: "event_loop_lag_ms",
    min: SERVER_LOG_LIMITS.event_loop_lag_ms.min,
    max: SERVER_LOG_LIMITS.event_loop_lag_ms.max,
    int: true,
  },
};

const WEB_GITHUB: Record<string, Limit> = {
  owner_name_timeout_seconds: {
    key: "owner_name_timeout_seconds",
    min: 1,
    max: 600,
    int: false,
  },
};

const WEB_READY: Record<string, Limit> = {
  probe_seconds: {
    key: "ready_probe_seconds",
    ...WEB_WAIT_RANGE,
    int: false,
  },
  start_seconds: {
    key: "start_wait_seconds",
    ...WEB_WAIT_RANGE,
    int: false,
  },
  tools_probe_seconds: {
    key: "tools_probe_seconds",
    ...WEB_WAIT_RANGE,
    int: false,
  },
};

const WEB_PAIRING: Record<string, Limit> = {
  requests_per_minute: {
    key: "pair_requests_per_minute",
    ...PAIR_LIMITS.pair_requests_per_minute,
  },
  approve_attempts: {
    key: "approve_attempts",
    ...PAIR_LIMITS.approve_attempts,
  },
  approve_window_seconds: {
    key: "approve_window_seconds",
    ...PAIR_LIMITS.approve_window_seconds,
  },
};

const WEB_AGENT_VIEW: Record<string, Limit> = {
  minutes: { key: "agent_view_minutes", ...AGENT_VIEW_RANGE, int: true },
};

const WEB_SESSIONS: Record<string, Limit> = {
  lock_wait_ms: {
    key: "sessions_lock_wait_ms",
    ...SESSIONS_LOCK_WAIT_RANGE,
    int: true,
  },
};

const AGENTS_LIST: Record<string, Limit> = {
  host_timeout_seconds: {
    key: "host_timeout_seconds",
    min: 1,
    max: 600,
    int: false,
  },
  refresh_timeout_seconds: {
    key: "refresh_timeout_seconds",
    min: 1,
    max: 600,
    int: false,
  },
};

const AGENTS_SHELL: Record<string, Limit> = {
  path_timeout_seconds: {
    key: "shell_path_timeout_seconds",
    min: SHELL_PATH_TIMEOUT.min,
    max: SHELL_PATH_TIMEOUT.max,
    int: false,
  },
};

const AGENTS_DRAFT: Record<string, Limit> = {
  hold_max_minutes: {
    key: "draft_hold_max_minutes",
    min: DRAFT_HOLD_MAX_MINUTES.min,
    max: DRAFT_HOLD_MAX_MINUTES.max,
    int: true,
  },
};

const AGENTS_RESUME: Record<string, Limit> = Object.fromEntries(
  Object.entries(AGENTS_RESUME_LIMITS).map(([k, l]) => [k, { key: k, ...l }]),
);

const AGENT_ISSUE_WRITES: Record<string, Limit> = {
  per_hour: {
    key: "issue_writes_per_hour",
    min: ISSUE_WRITES_PER_HOUR.min,
    max: ISSUE_WRITES_PER_HOUR.max,
    int: true,
  },
  visibility_minutes: {
    key: "issue_writes_visibility_minutes",
    min: ISSUE_WRITES_VISIBILITY_MINUTES.min,
    max: ISSUE_WRITES_VISIBILITY_MINUTES.max,
    int: true,
  },
};

const ADDRESS_CHECK: Record<string, Limit> = Object.fromEntries(
  Object.entries(ADDRESS_CHECK_LIMITS).map(([k, l]) => [
    k,
    {
      key:
        k === "unknown_keep_seconds"
          ? "address_unknown_keep_seconds"
          : `address_check_${k}`,
      min: l.min,
      max: l.max,
      int: k === "retries" || k === "drop_after",
    },
  ]),
);

const PROCESS_LOOKUP: Record<string, Limit> = Object.fromEntries(
  Object.entries(LOOKUP_LIMITS).map(([k, l]) => [
    k,
    { key: k, min: l.min, max: l.max, int: false },
  ]),
);

const AGENT_HOOKS: Record<string, Limit> = Object.fromEntries(
  Object.entries(HOOK_CALL_LIMITS).map(([k, l]) => [
    k,
    { key: k, min: l.min, max: l.max, int: k === "retries" },
  ]),
);

const FEEDBACK: Record<string, Limit> = Object.fromEntries(
  Object.entries(VISIBILITY_LIMITS).map(([k, l]) => [
    k,
    { key: k, min: l.min, max: l.max, int: false },
  ]),
);

const GITHUB_WATCH: Record<string, Limit> = Object.fromEntries(
  Object.entries(GITHUB_WATCH_LIMITS).map(([k, l]) => [
    k,
    { key: k, min: l.min, max: l.max, int: true },
  ]),
);

const AGENT_CONTEXT: Record<string, Limit> = Object.fromEntries(
  Object.entries(CONTEXT_WATCH_KEYS).map(([k, l]) => [k, { key: k, ...l }]),
);

const HELD_WRITES: Record<string, Limit> = {
  wait_minutes: {
    key: "wait_minutes",
    min: HELD_WAIT_MINUTES.min,
    max: HELD_WAIT_MINUTES.max,
    int: true,
  },
};

const HEALTH_POLL_LIMITS: Record<string, Limit> = {
  visible_seconds: {
    key: "visible_seconds",
    ...HEALTH_POLL.visible,
    int: true,
  },
  hidden_seconds: { key: "hidden_seconds", ...HEALTH_POLL.hidden, int: true },
};

const MENU_LOAD_LIMITS: Record<string, Limit> = {
  timeout_ms: {
    key: "menu_load_timeout_ms",
    min: MENU_LOAD.timeout_ms.min,
    max: MENU_LOAD.timeout_ms.max,
    int: true,
  },
};

const GIT_READS_LIMITS: Record<string, Limit> = {
  at_once: { key: "at_once", ...GIT_READS, int: true },
};

const LOG_LINES = { min: 1000, max: 1_000_000 };

type Patch = { ok: true } | { ok: false; error: string };

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

function limitError(name: string, l: Limit, v: unknown): string | null {
  if (v === null) return null;
  if (
    typeof v !== "number" ||
    !Number.isFinite(v) ||
    v < l.min ||
    v > l.max ||
    (l.int && !Number.isInteger(v))
  )
    return `${name} is ${l.int ? "a whole number" : "a number"} from ${l.min} to ${l.max}`;
  return null;
}

function patchBlock(
  user: Record<string, unknown>,
  field: string,
  block: string,
  limits: Record<string, Limit>,
  value: unknown,
  apply: (() => void)[],
): string | null {
  if (value === undefined) return null;
  if (!isObj(value))
    return `${field} is an object: ${Object.keys(limits).join(", ")}`;
  for (const [k, v] of Object.entries(value)) {
    const l = limits[k];
    if (!l)
      return `${field}.${k} is not a limit (${Object.keys(limits).join(", ")})`;
    const e = limitError(`${field}.${k}`, l, v);
    if (e) return e;
  }
  apply.push(() => {
    const [outer, inner] = block.split(".", 2) as [string, string?];
    const host: Record<string, unknown> = inner
      ? isObj(user[outer])
        ? { ...user[outer] }
        : {}
      : user;
    const name = inner ?? outer;
    const b = isObj(host[name]) ? { ...host[name] } : {};
    for (const [k, v] of Object.entries(value)) {
      const key = limits[k]!.key;
      if (v === null) delete b[key];
      else b[key] = v;
    }
    if (Object.keys(b).length) host[name] = b;
    else delete host[name];
    if (inner) {
      if (Object.keys(host).length) user[outer] = host;
      else delete user[outer];
    }
  });
  return null;
}

function patchAgentsLimits(
  user: Record<string, unknown>,
  value: unknown,
  apply: (() => void)[],
): string | null {
  if (value === undefined) return null;
  const keys: readonly string[] = AGENTS_SETTINGS_KEYS;
  if (!isObj(value)) return `the agents' limits are ${keys.join(", ")}`;
  for (const [k, v] of Object.entries(value)) {
    if (v === null && keys.includes(k)) continue;
    const e = agentsLimitValueError(k, v);
    if (e) return e;
  }
  apply.push(() => {
    const b = isObj(user.agents) ? { ...user.agents } : {};
    for (const [k, v] of Object.entries(value)) {
      if (v === null) delete b[k];
      else b[k] = v;
    }
    if (Object.keys(b).length) user.agents = b;
    else delete user.agents;
  });
  return null;
}

function patchSessions(
  user: Record<string, unknown>,
  value: unknown,
  apply: (() => void)[],
): string | null {
  if (value === undefined) return null;
  const keys: readonly string[] = SESSIONS_SETTINGS_KEYS;
  if (!isObj(value)) return `the terminal limits are ${keys.join(", ")}`;
  for (const [k, v] of Object.entries(value)) {
    if (!keys.includes(k))
      return `${k} is not a terminal limit (${keys.join(", ")})`;
    if (v === null) continue;
    const e = sessionsValueError(k, v);
    if (e) return e;
  }
  apply.push(() => {
    const b = isObj(user.sessions) ? { ...user.sessions } : {};
    for (const [k, v] of Object.entries(value)) {
      if (v === null) delete b[k];
      else b[k] = v;
    }
    if (Object.keys(b).length) user.sessions = b;
    else delete user.sessions;
  });
  return null;
}

export const PAGE_LIMITS = {
  panes_reconnect: ["max_failures", "window_seconds", "max_seconds"],
  crash_loop: ["restarts", "minutes", "max_wait_seconds"],
} as const;

const only = (all: Record<string, Limit>, names: readonly string[]) =>
  Object.fromEntries(names.map((n) => [n, all[n]!]));

function nameList(v: unknown): string[] | undefined {
  if (typeof v !== "string" && !Array.isArray(v)) return undefined;
  const names = (typeof v === "string" ? v.split(/[\s,]+/) : v).filter(
    (n) => n !== "",
  );
  return names.every(
    (n): n is string =>
      typeof n === "string" && /^[A-Za-z_][A-Za-z0-9_]*$/.test(n),
  )
    ? [...new Set(names)]
    : undefined;
}

function setServices(
  user: UserConfig,
  key: "login_env" | "login_env_skip",
  value: boolean | string[] | null,
): void {
  const services: Record<string, unknown> = { ...(user.services ?? {}) };
  if (value === null || (Array.isArray(value) && value.length === 0))
    delete services[key];
  else services[key] = value;
  if (Object.keys(services).length)
    user.services = services as UserConfig["services"];
  else delete user.services;
}

export function patchCliRows(
  user: Record<string, unknown>,
  body: Record<string, unknown>,
  { cli = false }: { cli?: boolean } = {},
): Patch {
  const panes = cli ? PANES : only(PANES, PAGE_LIMITS.panes_reconnect);
  const crash = cli ? CRASH : only(CRASH, PAGE_LIMITS.crash_loop);
  const apply: (() => void)[] = [];
  for (const k of ["local_dev", "cli_tabs"] as const) {
    const v = body[k];
    if (v === undefined) continue;
    if (v !== null && typeof v !== "boolean")
      return { ok: false, error: `${k} is true, false or null` };
    apply.push(() => {
      if (v === null) delete user[k];
      else user[k] = v;
    });
  }
  const keep = body.keep_running_after_logout;
  if (keep !== undefined) {
    if (keep !== null && typeof keep !== "boolean")
      return {
        ok: false,
        error: "keep_running_after_logout is true, false or null",
      };
    apply.push(() => {
      const a = isObj(user.agents) ? { ...user.agents } : {};
      if (keep === null) delete a.keep_running_after_logout;
      else a.keep_running_after_logout = keep;
      if (Object.keys(a).length) user.agents = a;
      else delete user.agents;
    });
  }
  const restore = body.restore_services_on_boot;
  if (restore !== undefined) {
    if (restore !== null && typeof restore !== "boolean")
      return {
        ok: false,
        error: "restore_services_on_boot is true, false or null",
      };
    apply.push(() => {
      const sv = isObj(user.services) ? { ...user.services } : {};
      if (restore === null) delete sv.restore_on_boot;
      else sv.restore_on_boot = restore;
      if (Object.keys(sv).length) user.services = sv;
      else delete user.services;
    });
  }
  const loginEnv = body.command_login_env;
  if (loginEnv !== undefined) {
    if (loginEnv !== null && typeof loginEnv !== "boolean")
      return { ok: false, error: "command_login_env is true, false or null" };
    apply.push(() => setServices(user, "login_env", loginEnv));
  }
  const skip = body.command_login_env_skip;
  if (skip !== undefined) {
    const names = skip === null ? null : nameList(skip);
    if (names === undefined)
      return {
        ok: false,
        error: "command_login_env_skip is variable names, comma-separated",
      };
    apply.push(() => setServices(user, "login_env_skip", names));
  }
  const lines = body.log_window_lines;
  if (lines !== undefined) {
    if (
      lines !== null &&
      !(
        typeof lines === "number" &&
        Number.isInteger(lines) &&
        lines >= LOG_LINES.min &&
        lines <= LOG_LINES.max
      )
    )
      return {
        ok: false,
        error: `log_window_lines is a whole number from ${LOG_LINES.min} to ${LOG_LINES.max}`,
      };
    apply.push(() => {
      if (lines === null) delete user.log_window_lines;
      else user.log_window_lines = lines;
    });
  }
  const wb = body.web_bridge;
  let bridgeRest: unknown = undefined;
  if (wb !== undefined) {
    if (!isObj(wb))
      return {
        ok: false,
        error: "web_bridge is an object: listen, probe_seconds",
      };
    const { listen, ...rest } = wb;
    if (
      listen !== undefined &&
      listen !== null &&
      listen !== "auto" &&
      listen !== "off"
    )
      return { ok: false, error: "web_bridge.listen is auto, off or null" };
    if (listen !== undefined)
      apply.push(() => {
        const w = isObj(user.web) ? { ...user.web } : {};
        if (listen === null) delete w.bridge_listen;
        else w.bridge_listen = listen;
        if (Object.keys(w).length) user.web = w;
        else delete user.web;
      });
    if (Object.keys(rest).length) bridgeRest = rest;
  }
  const av = body.web_agent_view;
  let viewRest: unknown = undefined;
  if (av !== undefined) {
    if (!isObj(av))
      return { ok: false, error: "web_agent_view is an object: on, minutes" };
    const { on, ...rest } = av;
    if (on !== undefined && on !== null && typeof on !== "boolean")
      return { ok: false, error: "web_agent_view.on is true, false or null" };
    if (on !== undefined)
      apply.push(() => {
        const w = isObj(user.web) ? { ...user.web } : {};
        if (on === null) delete w.agent_view;
        else w.agent_view = on;
        if (Object.keys(w).length) user.web = w;
        else delete user.web;
      });
    if (Object.keys(rest).length) viewRest = rest;
  }
  const ac = body.agent_context;
  let contextRest: unknown = undefined;
  if (ac !== undefined) {
    if (!isObj(ac))
      return {
        ok: false,
        error: `agent_context is an object: pause_after_loop, ${Object.keys(AGENT_CONTEXT).join(", ")}`,
      };
    const { pause_after_loop: pause, ...rest } = ac;
    if (pause !== undefined && pause !== null && typeof pause !== "boolean")
      return {
        ok: false,
        error: "agent_context.pause_after_loop is true, false or null",
      };
    if (pause !== undefined)
      apply.push(() => {
        const b = isObj(user.agent_context) ? { ...user.agent_context } : {};
        if (pause === null) delete b.pause_after_loop;
        else b.pause_after_loop = pause;
        if (Object.keys(b).length) user.agent_context = b;
        else delete user.agent_context;
      });
    if (Object.keys(rest).length) contextRest = rest;
  }
  const iw = body.agent_issue_writes;
  let issueRest: unknown = undefined;
  if (iw !== undefined) {
    if (!isObj(iw))
      return {
        ok: false,
        error:
          "agent_issue_writes is an object: roles, per_hour, visibility_minutes, public",
      };
    const { roles, public: pub, ...rest } = iw;
    if (pub !== undefined && pub !== null && typeof pub !== "boolean")
      return {
        ok: false,
        error: "agent_issue_writes.public is true, false or null",
      };
    if (pub !== undefined)
      apply.push(() => {
        const a = isObj(user.agents) ? { ...user.agents } : {};
        if (pub === null) delete a.issue_writes_public;
        else a.issue_writes_public = pub;
        if (Object.keys(a).length) user.agents = a;
        else delete user.agents;
      });
    if (
      roles !== undefined &&
      roles !== null &&
      !(
        Array.isArray(roles) &&
        roles.every(
          (r) => typeof r === "string" && /^[a-z][a-z0-9-]{0,31}$/.test(r),
        )
      )
    )
      return {
        ok: false,
        error:
          "agent_issue_writes.roles is a list of roles (lowercase letters, digits and -), or null",
      };
    if (roles !== undefined)
      apply.push(() => {
        const a = isObj(user.agents) ? { ...user.agents } : {};
        if (roles === null) delete a.issue_writes;
        else a.issue_writes = [...new Set(roles as string[])];
        if (Object.keys(a).length) user.agents = a;
        else delete user.agents;
      });
    if (Object.keys(rest).length) issueRest = rest;
  }
  const e =
    patchBlock(
      user,
      "agent_issue_writes",
      "agents",
      AGENT_ISSUE_WRITES,
      issueRest,
      apply,
    ) ??
    patchBlock(
      user,
      "agent_context",
      "agent_context",
      AGENT_CONTEXT,
      contextRest,
      apply,
    ) ??
    patchBlock(user, "web_bridge", "web", BRIDGE, bridgeRest, apply) ??
    patchBlock(user, "web_github", "web", WEB_GITHUB, body.web_github, apply) ??
    patchBlock(user, "web_ready", "web", WEB_READY, body.web_ready, apply) ??
    patchBlock(
      user,
      "web_pairing",
      "web",
      WEB_PAIRING,
      body.web_pairing,
      apply,
    ) ??
    patchBlock(
      user,
      "web_agent_view",
      "web",
      WEB_AGENT_VIEW,
      viewRest,
      apply,
    ) ??
    patchBlock(
      user,
      "web_sessions",
      "web",
      WEB_SESSIONS,
      body.web_sessions,
      apply,
    ) ??
    patchBlock(
      user,
      "panes_reconnect",
      "panes",
      panes,
      body.panes_reconnect,
      apply,
    ) ??
    patchBlock(user, "crash_loop", "web", crash, body.crash_loop, apply) ??
    patchBlock(
      user,
      "agents_list",
      "agents_list",
      AGENTS_LIST,
      body.agents_list,
      apply,
    ) ??
    patchBlock(user, "reports", "reports", REPORTS, body.reports, apply) ??
    patchBlock(
      user,
      "server_log",
      "server_log",
      SERVER_LOG,
      body.server_log,
      apply,
    ) ??
    patchBlock(
      user,
      "agents_shell",
      "agents",
      AGENTS_SHELL,
      body.agents_shell,
      apply,
    ) ??
    patchBlock(
      user,
      "agents_draft",
      "agents",
      AGENTS_DRAFT,
      body.agents_draft,
      apply,
    ) ??
    patchBlock(
      user,
      "agents_resume",
      "agents.resume",
      AGENTS_RESUME,
      body.agents_resume,
      apply,
    ) ??
    patchBlock(user, "feedback", "feedback", FEEDBACK, body.feedback, apply) ??
    patchBlock(
      user,
      "address_check",
      "web",
      ADDRESS_CHECK,
      body.address_check,
      apply,
    ) ??
    patchBlock(
      user,
      "process_lookup",
      "process_lookup",
      PROCESS_LOOKUP,
      body.process_lookup,
      apply,
    ) ??
    patchBlock(
      user,
      "agent_hooks",
      "agent_hooks",
      AGENT_HOOKS,
      body.agent_hooks,
      apply,
    ) ??
    patchSessions(user, body.sessions, apply) ??
    patchAgentsLimits(user, body.agents_limits, apply) ??
    patchBlock(
      user,
      "held_writes",
      "held_writes",
      HELD_WRITES,
      body.held_writes,
      apply,
    ) ??
    patchBlock(
      user,
      "health_poll",
      "health_poll",
      HEALTH_POLL_LIMITS,
      body.health_poll,
      apply,
    ) ??
    patchBlock(
      user,
      "menu_load",
      "web",
      MENU_LOAD_LIMITS,
      body.menu_load,
      apply,
    ) ??
    patchBlock(
      user,
      "git_reads",
      "git_reads",
      GIT_READS_LIMITS,
      body.git_reads,
      apply,
    ) ??
    patchBlock(user, "github", "github", GITHUB_WATCH, body.github, apply);
  if (e) return { ok: false, error: e };
  for (const f of apply) f();
  return { ok: true };
}
