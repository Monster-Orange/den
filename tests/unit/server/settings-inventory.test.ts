import { PAGE_LIMITS } from "../../../src/shared/settings-cli-rows.js";
import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { APPEARANCE_DEFAULTS } from "../../../src/ui/server/appearance-prefs.js";
import { GRAPH_DEFAULTS } from "../../../src/projects/graph-prefs.js";
import { SHELL_DEFAULTS } from "../../../src/ui/server/shell-prefs.js";
import { EMBED_DEFAULTS } from "../../../src/apps/embed-settings.js";
import {
  DEN_SETTINGS,
  DEN_SETTING_CATEGORIES,
} from "../../../src/settings/ui/settings-registry.js";

const INDEX = fs.readFileSync(
  path.join(process.cwd(), "src", "ui", "server", "index.ts"),
  "utf-8",
);

const BLOCKS: Record<string, Record<string, unknown>> = {
  graph: GRAPH_DEFAULTS as unknown as Record<string, unknown>,
  appearance: APPEARANCE_DEFAULTS as unknown as Record<string, unknown>,
  shell: SHELL_DEFAULTS as unknown as Record<string, unknown>,
  panes_reconnect: Object.fromEntries(
    PAGE_LIMITS.panes_reconnect.map((k) => [k, true]),
  ),
  crash_loop: Object.fromEntries(PAGE_LIMITS.crash_loop.map((k) => [k, true])),
  web_bridge: { listen: true, probe_seconds: true },
  web_github: { owner_name_timeout_seconds: true },
  web_ready: {
    probe_seconds: true,
    start_seconds: true,
    tools_probe_seconds: true,
  },
  web_pairing: {
    requests_per_minute: true,
    approve_attempts: true,
    approve_window_seconds: true,
  },
  web_local_reads: { need_proof: true },
  web_agent_view: { on: true, minutes: true },
  web_sessions: { lock_wait_ms: true },
  gate_slots: {
    cpu_slots: true,
    cpu_slots_beside_browser: true,
    cpu_slots_beside_release_browser: true,
    cpu_hold_load: true,
    load_hold_per_core: true,
    max_start_load: true,
    max_start_wait_minutes: true,
    reap_grace_seconds: true,
    memory_free_min_percent: true,
    vm_memory_share: true,
    swap_hold_gb: true,
    swap_grow_gb: true,
    swap_grow_window_seconds: true,
    lock_wait_seconds: true,
    memory_reading_keep_seconds: true,
    local_browser_slots: true,
    overrun_margin_minutes: true,
    overrun_bell_multiple: true,
    remote_renew_seconds: true,
    remote_lapse_seconds: true,
    remote_max_slots: true,
    remote_max_asks: true,
    priority_max: true,
    priority_pass_limit_minutes: true,
    release_pass_other_kind_minutes: true,
    priority_agents: true,
    priority_runners: true,
    claim_minutes: true,
    mcp_renew_minutes: true,
    mcp_lapse_minutes: true,
    mcp_grace_minutes: true,
    waiter_return_minutes: true,
    holder_silent_minutes: true,
    box_check_timeout_seconds: true,
    box_recheck_seconds: true,
    browser_requires_container: true,
    class_order: true,
    class_map: true,
    class_windows: true,
    browser_box_default: true,
    browser_host_only: true,
    route_agents: true,
    route_commands: true,
    throwaway_sweep: true,
  },
  agents_list: { host_timeout_seconds: true, refresh_timeout_seconds: true },
  agents_limits: {
    max_concurrent: true,
    max_per_project: true,
    max_subagents: true,
    subagents_respect_load_hold: true,
    restart_after_update: true,
    handoff_queue_minutes: true,
  },
  reports: {
    screenshot_keep_days: true,
    screenshot_max_mb: true,
    hub_screenshot_max_mb: true,
    hub_timeout_seconds: true,
  },
  server_log: { max_mb: true, slow_request_ms: true, event_loop_lag_ms: true },
  agents_shell: { path_timeout_seconds: true },
  agents_draft: { hold_max_minutes: true },
  agents_resume: {
    batch: true,
    gap_seconds: true,
    load_ceiling: true,
    max_wait_seconds: true,
  },
  coach: { enabled: true, run_at: true, idle_minutes: true, triage: true },
  agent_issue_writes: {
    roles: true,
    per_hour: true,
    visibility_minutes: true,
    public: true,
  },
  agent_context: {
    compaction_loop_count: true,
    compaction_loop_minutes: true,
    pause_after_loop: true,
    instruction_share_percent: true,
    context_tokens: true,
  },
  embed: EMBED_DEFAULTS as unknown as Record<string, unknown>,
  alerts: {
    desktop: true,
    phone: true,
    quiet_from: true,
    quiet_to: true,
    push_timeout_seconds: true,
    push_ttl_seconds: true,
    finished: true,
    sound: true,
    tab_count: true,
    tab_first_seconds: true,
    max_streams: true,
  },
  feedback: {
    visibility_cache_hours: true,
    visibility_timeout_seconds: true,
    visibility_retry_seconds: true,
  },
  address_check: {
    timeout_seconds: true,
    retries: true,
    cache_seconds: true,
    drop_after: true,
    unknown_keep_seconds: true,
  },
  process_lookup: { first_seconds: true, retry_seconds: true },
  sessions: {
    max_concurrent: true,
    close_grace_seconds: true,
    size_claim_grace_seconds: true,
    size_leave_grace_seconds: true,
    io_ping_seconds: true,
    pty_close_seconds: true,
    pty_warn_above: true,
    pty_machine_warn_percent: true,
  },
  agent_hooks: {
    timeout_seconds: true,
    retries: true,
    backoff_seconds: true,
  },
  github: {
    watch_interval_seconds: true,
    watch_max_interval_seconds: true,
    api_budget_floor: true,
    watches_max: true,
    watch_stale_minutes: true,
    watch_max_open_hours: true,
    rerun_look_minutes: true,
    watch_retell_minutes: true,
    watch_retell_tries: true,
  },
  held_writes: { wait_minutes: true },
  health_poll: { visible_seconds: true, hidden_seconds: true },
  menu_load: { timeout_ms: true },
  git_reads: { at_once: true },
  hub_groups: { mode: true, cache_seconds: true },
};

function acceptedKeys(source: string): string[] {
  const start = source.indexOf('if (pathname === "/api/settings") {');
  expect(start).toBeGreaterThan(0);
  const post = source.indexOf('if (req.method === "POST") {', start);
  const end = source.slice(post).search(/\n\s*if \(\s*pathname\b/) + post;
  expect(end).toBeGreaterThan(post);
  const handler = source.slice(post, end);
  const top = [
    ...new Set([...handler.matchAll(/\bbody\.([a-z_]+)/g)].map((m) => m[1])),
  ];
  expect(top.length).toBeGreaterThan(0);
  return top.flatMap((k) =>
    BLOCKS[k] ? Object.keys(BLOCKS[k]).map((sub) => `${k}.${sub}`) : [k],
  );
}

function unregistered(
  accepted: string[],
  rows: readonly { keys?: string[] }[],
): string[] {
  const covered = new Set(rows.flatMap((r) => r.keys ?? []));
  return accepted.filter((k) => !covered.has(k));
}

describe("the settings inventory (R21)", () => {
  const accepted = acceptedKeys(INDEX);

  it("reads every key POST /api/settings accepts from the handler", () => {
    expect(accepted.sort()).toEqual(
      [
        "agents_default_mode",
        "agents_account_pairs",
        "agents_git_email",
        "agents_git_name",
        "agents_layout",
        "agents_list_view",
        "agents_pins",
        "agents_mine",
        "agents_helpers_shown",
        "appearance.mode",
        "bell_dialog_minutes",
        "bell_fold_days",
        "bell_kinds",
        "appearance.theme",
        "editor",
        "editor_open",
        "editor_overrides",
        "graph.density",
        "graph.direction",
        "graph.group",
        "graph.groupBy",
        "graph.panelWidth",
        "graph.workspaces",
        "hub_allow_tools",
        "hub_delivery_loop",
        "hub_skills",
        "hub_delivery_max_queue_days",
        "hub_url",
        "language",
        "time_zone",
        "machine_name",
        "edge_publish_addresses",
        "edge_server",
        "server_agent_self_update",
        "server_agent_pin_commit",
        "server_agent_team_version",
        "restore_services_on_boot",
        "command_login_env",
        "command_login_env_skip",
        "shell.collapsed",
        "shell.dock",
        "shell.dockHeight",
        "shell.folded",
        "shell.hidden",
        "shell.order",
        "shell.pins",
        "shell.projectColours",
        "shell.projectOrder",
        "terminal",
        "cli_tabs",
        "coach_counts",
        "local_dev",
        "log_window_lines",
        "panes_reconnect.max_failures",
        "panes_reconnect.window_seconds",
        "panes_reconnect.max_seconds",
        "crash_loop.restarts",
        "crash_loop.minutes",
        "crash_loop.max_wait_seconds",
        "web_agent_view.minutes",
        "web_agent_view.on",
        "web_bridge.listen",
        "web_bridge.probe_seconds",
        "web_github.owner_name_timeout_seconds",
        "github.watch_interval_seconds",
        "github.watch_max_interval_seconds",
        "github.api_budget_floor",
        "github.watches_max",
        "github.watch_stale_minutes",
        "github.watch_max_open_hours",
        "github.rerun_look_minutes",
        "github.watch_retell_minutes",
        "github.watch_retell_tries",
        "web_local_reads.need_proof",
        "web_pairing.approve_attempts",
        "web_pairing.approve_window_seconds",
        "web_pairing.requests_per_minute",
        "web_ready.probe_seconds",
        "web_ready.start_seconds",
        "web_ready.tools_probe_seconds",
        "web_sessions.lock_wait_ms",
        "gate_slots.box_check_timeout_seconds",
        "gate_slots.box_recheck_seconds",
        "gate_slots.browser_box_default",
        "gate_slots.browser_host_only",
        "gate_slots.browser_requires_container",
        "gate_slots.claim_minutes",
        "gate_slots.class_map",
        "gate_slots.class_order",
        "gate_slots.class_windows",
        "gate_slots.cpu_hold_load",
        "gate_slots.cpu_slots",
        "gate_slots.cpu_slots_beside_browser",
        "gate_slots.cpu_slots_beside_release_browser",
        "gate_slots.load_hold_per_core",
        "gate_slots.local_browser_slots",
        "gate_slots.max_start_load",
        "gate_slots.max_start_wait_minutes",
        "gate_slots.mcp_grace_minutes",
        "gate_slots.mcp_lapse_minutes",
        "gate_slots.mcp_renew_minutes",
        "gate_slots.memory_free_min_percent",
        "gate_slots.memory_reading_keep_seconds",
        "gate_slots.overrun_bell_multiple",
        "gate_slots.overrun_margin_minutes",
        "gate_slots.priority_agents",
        "gate_slots.priority_max",
        "gate_slots.priority_pass_limit_minutes",
        "gate_slots.priority_runners",
        "gate_slots.reap_grace_seconds",
        "gate_slots.release_pass_other_kind_minutes",
        "gate_slots.route_agents",
        "gate_slots.route_commands",
        "gate_slots.remote_lapse_seconds",
        "gate_slots.remote_max_asks",
        "gate_slots.remote_max_slots",
        "gate_slots.remote_renew_seconds",
        "gate_slots.swap_hold_gb",
        "gate_slots.swap_grow_gb",
        "gate_slots.swap_grow_window_seconds",
        "gate_slots.lock_wait_seconds",
        "gate_slots.throwaway_sweep",
        "gate_slots.vm_memory_share",
        "gate_slots.waiter_return_minutes",
        "gate_slots.holder_silent_minutes",
        "agents_list.host_timeout_seconds",
        "agents_list.refresh_timeout_seconds",
        "agents_limits.max_concurrent",
        "agents_limits.max_subagents",
        "agents_limits.subagents_respect_load_hold",
        "agents_limits.restart_after_update",
        "agents_limits.handoff_queue_minutes",
        "skill_packs",
        "agents_limits.max_per_project",
        "reports.screenshot_keep_days",
        "reports.screenshot_max_mb",
        "reports.hub_screenshot_max_mb",
        "reports.hub_timeout_seconds",
        "server_log.max_mb",
        "server_log.slow_request_ms",
        "server_log.event_loop_lag_ms",
        "agents_shell.path_timeout_seconds",
        "agents_draft.hold_max_minutes",
        "agent_issue_writes.roles",
        "agent_issue_writes.per_hour",
        "agent_issue_writes.visibility_minutes",
        "agent_issue_writes.public",
        "coach.enabled",
        "coach.run_at",
        "coach.idle_minutes",
        "coach.triage",
        "agent_context.compaction_loop_count",
        "agent_context.compaction_loop_minutes",
        "agent_context.pause_after_loop",
        "agent_context.instruction_share_percent",
        "agent_context.context_tokens",
        "embed.url_max_chars",
        "embed.origins",
        "embed.key_minutes",
        "embed.context_max_kb",
        "embed.feed_event_max_kb",
        "embed.feed_events_per_minute",
        "embed.feed_max_streams",
        "embed.feed_keep_events",
        "embed.feed_read_max_kb",
        "embed.feed_list_timeout_seconds",
        "embed.feed_list_max_mb",
        "embed.paste_max_kb",
        "alerts.desktop",
        "alerts.phone",
        "alerts.quiet_from",
        "alerts.quiet_to",
        "alerts.push_timeout_seconds",
        "alerts.push_ttl_seconds",
        "alerts.finished",
        "alerts.sound",
        "alerts.tab_count",
        "alerts.tab_first_seconds",
        "alerts.max_streams",
        "embed.app_key_audit_window_seconds",
        "approvals_policy",
        "approvals_watch",
        "approvals_writes",
        "approvals_critical",
        "approvals_settings",
        "install_mode",
        "feedback.visibility_cache_hours",
        "feedback.visibility_timeout_seconds",
        "feedback.visibility_retry_seconds",
        "address_check.timeout_seconds",
        "address_check.retries",
        "address_check.cache_seconds",
        "address_check.drop_after",
        "address_check.unknown_keep_seconds",
        "process_lookup.first_seconds",
        "process_lookup.retry_seconds",
        "sessions.close_grace_seconds",
        "sessions.max_concurrent",
        "sessions.pty_close_seconds",
        "sessions.pty_machine_warn_percent",
        "sessions.pty_warn_above",
        "sessions.size_claim_grace_seconds",
        "sessions.size_leave_grace_seconds",
        "sessions.io_ping_seconds",
        "agent_hooks.timeout_seconds",
        "agent_hooks.retries",
        "agent_hooks.backoff_seconds",
        "held_writes.wait_minutes",
        "health_poll.visible_seconds",
        "health_poll.hidden_seconds",
        "menu_load.timeout_ms",
        "git_reads.at_once",
        "hub_groups.mode",
        "hub_new_text_versions",
        "hub_groups.cache_seconds",
        "agents_resume.batch",
        "agents_resume.gap_seconds",
        "agents_resume.load_ceiling",
        "agents_resume.max_wait_seconds",
      ].sort(),
    );
  });

  it("every accepted key has a registry row", () => {
    expect(unregistered(accepted, DEN_SETTINGS)).toEqual([]);
  });

  it("catches a key the server accepts with no row", () => {
    expect(unregistered([...accepted, "graph.zoom"], DEN_SETTINGS)).toEqual([
      "graph.zoom",
    ]);
    expect(
      unregistered(
        accepted,
        DEN_SETTINGS.filter((r) => r.id !== "terminal"),
      ),
    ).toEqual(["terminal"]);
  });

  it("no row claims a key the server does not accept", () => {
    const known = new Set(accepted);
    const claimed = DEN_SETTINGS.flatMap((r) => r.keys ?? []);
    expect(claimed.filter((k) => !known.has(k))).toEqual([]);
  });
});

describe("the registry's rules", () => {
  it("every row has a scope: user, workspace or distribution", () => {
    const bad = DEN_SETTINGS.filter(
      (r) => !["user", "workspace", "distribution"].includes(r.scope),
    ).map((r) => r.id);
    expect(bad).toEqual([]);
  });

  it("a distribution row is read-only: it has no write", () => {
    const dist = DEN_SETTINGS.filter((r) => r.scope === "distribution");
    expect(dist.length).toBeGreaterThan(0);
    expect(
      dist
        .filter((r) => "write" in r && r.write !== undefined)
        .map((r) => r.id),
    ).toEqual([]);
  });

  it("only rows that store an /api/settings key or a workspace's settings write", () => {
    for (const r of DEN_SETTINGS) {
      const writes = "write" in r && typeof r.write === "function";
      const stores = (("keys" in r && r.keys) || []).length > 0;
      const ownRoute = r.control.type === "custom";
      expect([r.id, writes]).toEqual([
        r.id,
        stores || (r.scope === "workspace" && !ownRoute),
      ]);
    }
  });

  it("every row is complete and in a category that exists", () => {
    const cats = new Set(DEN_SETTING_CATEGORIES.map((c) => c.id));
    const ids = new Set<string>();
    for (const r of DEN_SETTINGS) {
      expect(ids.has(r.id)).toBe(false);
      ids.add(r.id);
      expect(cats.has(r.category)).toBe(true);
      expect(typeof r.label).toBe("string");
      expect(r.description.length).toBeGreaterThan(10);
      expect(Array.isArray(r.keywords)).toBe(true);
      expect(typeof r.read).toBe("function");
      expect(typeof r.control.type).toBe("string");
    }
  });

  it("the shell refuses a distribution row with a write, or an unknown scope", () => {
    const shell = fs.readFileSync(
      path.join(
        process.cwd(),
        "src",
        "ui",
        "server",
        "public",
        "../../../page-frame/ui/shell.js",
      ),
      "utf-8",
    );
    expect(shell).toMatch(
      /scope === "distribution" && r\.write\)\s*throw new Error/,
    );
    expect(shell).toMatch(
      /var SCOPES = \["user", "workspace", "distribution"\]/,
    );
  });
});
