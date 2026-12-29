const WHY = {
  policy: ["approval_policy"],
  secret: ["gate_runner_token_create", "embed_key_create", "embed_key_revoke"],
  tools: [
    "project_mcp_add",
    "project_mcp_update",
    "project_mcp_remove",
    "persona_create",
    "persona_update",
    "persona_hub_allow",
    "repo_add",
    "den_env_hold_on",
    "den_env_allow_keep",
  ],
  address: ["web_url_set", "hub_connect"],
  publish: ["persona_copy_all", "report"],
  machine: [
    "host_login_agent_install",
    "host_login_agent_uninstall",
    "host_restart",
    "state_folder_own",
    "den_update",
    "den_restart",
  ],
  tests: [
    "verify_run",
    "gate_box_set",
    "gate_box_remove",
    "gate_runner_entry_set",
    "test_person_setup",
  ],
  apps: ["project_event_feed_add", "project_event_feed_remove"],
};

export const whyOf = (kind) =>
  Object.keys(WHY).find((k) => WHY[k].includes(kind)) ?? "other";
