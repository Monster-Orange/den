const prefixed = (from, to) => (key) =>
  key.startsWith(from) ? to + key.slice(from.length) : null;

const KEYS = {
  agents_default_mode: "agents.default_mode",
  agents_account_pairs: "agents.account_pairs",
  agents_git_name: "agents.git.name",
  agents_git_email: "agents.git.email",
  agents_layout: "agents.layout",
  agents_list_view: "agents.list_view",
  agents_pins: "agents.pins",
  agents_mine: "agents.mine",
  agents_helpers_shown: "agents.helpers_shown",
  coach_counts: "agents.coach_counts",
  "coach.enabled": "agents.coach.enabled",
  "coach.run_at": "agents.coach.run_at",
  "coach.idle_minutes": "agents.coach.idle_minutes",
  "coach.triage": "agents.coach.triage",
  "agents_shell.path_timeout_seconds": "agents.shell_path_timeout_seconds",
  "agents_draft.hold_max_minutes": "agents.draft_hold_max_minutes",
  "agent_issue_writes.roles": "agents.issue_writes",
  "web_local_reads.need_proof": "web.local_reads_need_proof",
  "web_agent_view.on": "web.agent_view",
  "web_agent_view.minutes": "web.agent_view_minutes",
  "web_pairing.requests_per_minute": "web.pair_requests_per_minute",
  "web_ready.probe_seconds": "web.ready_probe_seconds",
  "web_ready.start_seconds": "web.start_wait_seconds",
  "web_ready.tools_probe_seconds": "web.tools_probe_seconds",
  "address_check.unknown_keep_seconds": "web.address_unknown_keep_seconds",
  "menu_load.timeout_ms": "web.menu_load_timeout_ms",
  machine_name: "web.machine_name",
  edge_server: "edge.server",
  edge_publish_addresses: "edge.publish_addresses",
  restore_services_on_boot: "services.restore_on_boot",
  command_login_env: "services.login_env",
  command_login_env_skip: "services.login_env_skip",
  server_agent_self_update: "server_agent.self_update",
  server_agent_pin_commit: "server_agent.pin_commit",
  server_agent_team_version: "server_agent.team_version",
  approvals_policy: "approvals.policy",
  approvals_watch: "approvals.watch",
  approvals_critical: "approvals.critical",
  approvals_settings: "approvals.settings",
  approvals_writes: "approvals.writes",
  hub_allow_tools: "hub.allow_tools",
  hub_url: "hub.url",
  hub_delivery_loop: "hub.delivery_loop",
  hub_skills: "hub.skills",
  hub_new_text_versions: "hub.new_text_versions",
  hub_delivery_max_queue_days: "hub.delivery_max_queue_days",
  "hub_groups.mode": "hub.groups",
  "hub_groups.cache_seconds": "hub.groups_cache_seconds",
  bell_kinds: "notifications.kinds",
  bell_fold_days: "notifications.fold_days",
  bell_dialog_minutes: "notifications.dialog_minutes",
  "alerts.quiet_from": "alerts.quiet.from",
  "alerts.quiet_to": "alerts.quiet.to",
};

const PREFIXES = [
  prefixed("agents_limits.", "agents."),
  prefixed("agents_resume.", "agents.resume."),
  prefixed("agent_issue_writes.", "agents.issue_writes_"),
  prefixed("crash_loop.", "web.crash_loop_"),
  prefixed("address_check.", "web.address_check_"),
  prefixed("web_bridge.", "web.bridge_"),
  prefixed("web_github.", "web."),
  prefixed("web_pairing.", "web."),
  prefixed("web_sessions.", "web.sessions_"),
  prefixed("panes_reconnect.", "panes.reconnect_"),
];

const pathOf = (key) =>
  KEYS[key] ?? PREFIXES.map((f) => f(key)).find(Boolean) ?? key;

const SETTINGS_ROWS = [
  "limits",
  "look",
  "integrations",
  "network",
  "agent_powers",
];

const ROWS = {
  ...Object.fromEntries(
    SETTINGS_ROWS.map((c) => [
      `agents.settings_${c}`,
      [`approvals.settings.${c}`],
    ]),
  ),
  ...Object.fromEntries(
    ["waiting", "finished", "hub", "pr", "release", "pick", "shared"].map(
      (k) => [`notifications.${k}`, [`notifications.kinds.${k}`]],
    ),
  ),
  "agents.skill_packs.pstack": ["skill_packs.pstack"],
  "agents.hub": ["hub.allow_tools", "hub.url", "hub.token", "hub.mcp_url"],
  "agents.runtimes": ["agents.runtimes"],
  "server.address": ["web.url"],
  "server.gate_boxes": ["gate_slots.boxes"],
  "server.gate_runner_entries": ["gate_slots.runner_entries"],
};

const PROJECT_ROWS = {
  "workspace.editor": ["editor"],
  "workspace.name": ["name"],
  "workspace.hub": ["hub_project"],
  "workspace.runtimes": ["agents.runtimes"],
  "workspace.mcp_servers": ["agents.mcp_servers"],
  "workspace.agent_reads": [],
  "workspace.event_feeds": ["agents.event_feeds"],
  "workspace.agents_mode": ["agents.permission"],
  "workspace.agents_max_per_project": ["agents.max_per_project"],
  "workspace.approvals_policy": ["approvals.policy"],
  "workspace.approvals_watch": ["approvals.watch"],
  "workspace.approvals_writes": ["approvals.writes"],
  "workspace.approvals_critical": ["approvals.critical"],
  "workspace.hub_delivery_loop": ["hub_delivery_loop"],
  "workspace.hub_delivery_loop_extra": ["hub_delivery_loop_extra"],
};

export function storedAt(r, workspace) {
  if (r.scope === "distribution") return null;
  if (PROJECT_ROWS[r.id]) return { project: true, paths: PROJECT_ROWS[r.id] };
  if (r.id === "workspace.colour")
    return { paths: [`shell.projectColours.${workspace}`] };
  const paths = ROWS[r.id] ?? (r.keys ?? []).map(pathOf);
  return paths.length ? { paths } : null;
}
