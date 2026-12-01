export const WRITE_KINDS = [
  ["projects", "workspace_create"],
  ["projects", "repo_add"],
  ["projects", "repo_clone"],
  ["projects", "project_mode"],
  ["projects", "project_agent_cap"],
  ["projects", "project_mcp_add"],
  ["projects", "project_mcp_update"],
  ["projects", "project_mcp_remove"],
  ["projects", "project_event_feed_add"],
  ["projects", "project_event_feed_remove"],
  ["projects", "hub_project_create"],
  ["projects", "hub_link"],
  ["projects", "service_try"],
  ["projects", "verify_run"],
  ["projects", "pr_close"],
  ["agents", "agent_create"],
  ["agents", "agent_mode"],
  ["agents", "agent_folder"],
  ["agents", "agent_sandbox_set"],
  ["agents", "agent_import"],
  ["agents", "persona_create"],
  ["agents", "persona_update"],
  ["den", "setting_change"],
  ["den", "approval_policy"],
  ["den", "den_update"],
  ["den", "den_restart"],
  ["den", "host_restart"],
  ["den", "den_pin_commit"],
  ["den", "den_sandbox_on"],
  ["den", "den_env_hold_on"],
  ["den", "den_env_allow_keep"],
  ["den", "web_url_set"],
  ["den", "state_folder_own"],
  ["den", "hub_connect"],
  ["den", "report"],
  ["tests", "gate_settings_set"],
  ["tests", "gate_box_set"],
  ["tests", "gate_box_remove"],
  ["tests", "gate_runner_token_create"],
  ["tests", "gate_runner_entry_set"],
  ["tests", "test_person_setup"],
  ["keys", "embed_key_create"],
  ["keys", "embed_key_revoke"],
];

export const WRITE_GROUPS = ["projects", "agents", "den", "tests", "keys"];

const helpOf = (row) => {
  const h = String(row.description ?? "").split(". Comma-separated")[0];
  return h.endsWith(".") ? h : `${h}.`;
};

export function criticalShell(ctx, row, list) {
  const t = (k, v) => ctx.shell.t(k, v);
  return {
    kind: "toggles",
    id: `${row.id}|set`,
    label: row.label,
    help: helpOf(row),
    value: Array.isArray(list) ? list : [],
    groups: WRITE_GROUPS.map((g) => ({
      label: t(`crit.g.${g}`),
      items: WRITE_KINDS.filter(([grp]) => grp === g).map(([, kind]) => ({
        value: kind,
        label: t(`crit.k.${kind}`),
      })),
    })),
  };
}

export async function listAct(action, list, value, save, known = null) {
  if (String(action).split("|")[1] !== "set" || !Array.isArray(value))
    return false;
  const keep = known
    ? (Array.isArray(list) ? list : []).filter((k) => !known(k))
    : [];
  const next = [...new Set([...keep, ...value])];
  if ((await save(next.join(", "))) === false) throw new Error("save");
  return true;
}

export const isWriteKind = (k) => WRITE_KINDS.some(([, x]) => x === k);
