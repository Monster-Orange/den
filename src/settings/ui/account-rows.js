export const ACCOUNT_PANES = [
  "profile",
  "alerts",
  "appearance",
  "editor",
  "navigation",
  "graph",
  "agents",
];

export const ACCOUNT_GROUPS = {
  profile: "acd.gAccount",
  alerts: "acd.gAccount",
  appearance: "acd.gLook",
  editor: "acd.gLook",
  navigation: "acd.gLook",
  graph: "acd.gLook",
  agents: "acd.gLook",
};

const BY_CATEGORY = {
  appearance: "appearance",
  editor: "editor",
  navigation: "navigation",
  graph: "graph",
  notifications: "alerts",
};

const BY_ROW = {
  "notifications.hub": "alerts",
  "notifications.pick": "alerts",
  "notifications.shared": "alerts",
  "agents.layout": "agents",
  "agents.coach_counts": "agents",
  "agents.helpers_shown": "agents",
};

const STAYS = new Set(["appearance.org-theme", "shell.projectOrder"]);

export function accountPane(row) {
  if (!row || STAYS.has(row.id)) return null;
  return BY_ROW[row.id] ?? BY_CATEGORY[row.category] ?? null;
}

export function withAccountPane(row) {
  const pane = accountPane(row);
  return pane ? { ...row, account: pane } : row;
}

export function movedCategory(id) {
  return BY_CATEGORY[id] ?? null;
}

export function accountPaneFor(target, rows = []) {
  if (!target) return null;
  if (!BY_CATEGORY[target] && rows.some((r) => r.category === target)) return null;
  if (ACCOUNT_PANES.includes(target)) return target;
  if (BY_CATEGORY[target]) return BY_CATEGORY[target];
  const row = rows.find((r) => r.id === target);
  return row ? accountPane(row) : (BY_ROW[target] ?? null);
}
