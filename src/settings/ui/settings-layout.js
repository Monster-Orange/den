const DROPPED =
  /^(appearance\.org-theme|cli\.web_port|distribution\.(brand|domain|environments|github_org|orgs|web_port))$/;

const MOVES = [
  [
    /^server\.(self_update|update_check|team_version|maintainer|pin_commit)$/,
    "updates",
  ],
  [/^server\.gate_/, "tests"],
  [/^server\.(github_|owner_name_timeout$)/, "github"],
  [/^server\.(address|bridge_|edge_)/, "access"],
  [/^cli\.(signin|sudo)$/, "access"],
  [/^cli\.(local_dev|cli_tabs|log_window_lines)$/, "server"],
];

export function sectionOf(row) {
  if (DROPPED.test(row.id)) return null;
  return MOVES.find(([re]) => re.test(row.id))?.[1] ?? row.category;
}

const exact = (list) => {
  const ids = list.split(" ");
  const rank = (id) => {
    const own = ids.indexOf(id);
    if (own >= 0) return own;
    return ids.findIndex(
      (x) => id.startsWith(`${x}|`) || id.startsWith(`${x}.`),
    );
  };
  return { test: (id) => rank(id) >= 0, rank };
};
const gate = (names) => new RegExp(`^server\\.gate_(${names})`);
const gateRow = (names) => gate(`(${names})([.|]|$)`);
const shown = (heading, match) => ({ heading, match, more: false });
const under = (heading, match) => ({ heading, match, more: true });

const PLANS = {
  server: [
    shown(
      "",
      exact(
        "server.restart server.install_mode server.restore_services server.sessions_max cli.local_dev cli.cli_tabs",
      ),
    ),
    under("terminals", /^(server\.sessions_|cli\.log_window_lines$)/),
    under(
      "health",
      /^server\.(health_poll|git_reads|ready_probe|start_wait|tools_probe|lookup_|menu_load_timeout)/,
    ),
    under("crash", /^server\.crash_loop/),
    under(
      "reports",
      /^server\.(report_|server_log_max|slow_request_ms|event_loop_lag_ms)/,
    ),
    under("other", /./),
  ],
  tests: [
    shown("atOnce", gateRow("cpu|local_browser")),
    shown(
      "machines",
      /^server\.gate_(boxes|box_default|runners|runner_entr[a-z_]*)([.|]|$)/,
    ),
    shown("today", gateRow("route_agents|browser_container|outside")),
    under(
      "holdBack",
      gate("cpu_beside|load|memory|swap|vm|cpu_hold|max_start"),
    ),
    under("order", gate("priority|class|release|waiter")),
    under("timeLimits", gate("reap|overrun|remote|mcp|claim|box")),
    under("other", /./),
  ],
  github: [
    shown(
      "",
      exact("server.github_watch_interval server.github_api_budget_floor"),
    ),
    under("", /./),
  ],
  access: [
    shown(
      "",
      exact(
        "access.owner access.devices access.devices|signout access.waiting access.pair access.pair|form cli.signin server.address access.machine_name access.agent_view access.local_reads_need_proof",
      ),
    ),
    under("", /./),
  ],
  agents: [
    shown(
      "runtimes",
      /^agents\.(runtimes(\|[^|]+(\|(path|others))?)?$|keep_running\|on)/,
    ),
    shown("howMany", exact("agents.max_concurrent agents.max_subagents")),
    shown("", /^agents\.account_pairs(\||\.|$)/),
    shown("changes", /^agents\.settings_/),
    shown("skills", /^agents\.(skill_packs($|\.)|personas|coach$)/),
    shown(
      "github",
      exact("agents.issue_writes agents.git_name agents.git_email"),
    ),
    under("signIn", /^agents\.(runtimes|keep_running)/),
    under("fresh", /^agents\.(rotation|compaction)/),
    under("restarts", /^agents\.(resume|restart_after|handoff)/),
    under("timing", /./),
  ],
  embed: [shown("", exact("embed.origins embed.app_keys")), under("", /./)],
};

const PACK_ROW = /^agents\.skill_packs\.([^.|]+)(\.about$|\.skills$|\|skill\|)/;

function folded(rows, tr) {
  const skills = new Map();
  for (const r of rows) {
    const [, pack, part] = PACK_ROW.exec(r.id) ?? [];
    if (part === "|skill|") skills.set(pack, (skills.get(pack) ?? 0) + 1);
  }
  return rows.map((r) => {
    const n = skills.get(PACK_ROW.exec(r.id)?.[1]);
    return n
      ? { ...r, fold: tr("set.layout.chooseSkills").replace("{n}", n) }
      : r;
  });
}

export function layoutRows(section, rows, tr) {
  const plan = PLANS[section];
  if (!plan) return rows;
  const at = (r) => plan.findIndex((p) => p.match.test(r.id));
  return folded(rows, tr)
    .map((r, i) => {
      const n = at(r);
      return { r, n, i: plan[n]?.match.rank?.(r.id) ?? i };
    })
    .sort((a, b) => a.n - b.n || a.i - b.i)
    .map(({ r, n }) => {
      const p = plan[n];
      if (!p) return r;
      return {
        ...r,
        ...(p.more ? { more: true } : {}),
        ...(p.heading ? { heading: tr(`set.layout.${p.heading}`) } : {}),
      };
    });
}
