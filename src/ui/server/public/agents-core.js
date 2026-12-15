import { reconnectOptions } from "/pane-reconnect.js";

const t = (key, vars) => window.denShell?.t?.(key, vars) ?? key;
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const api = (method, url, body, opts) =>
  window.denShell.api(method, url, body, opts);
const CLI = "__DEN_CLI__";
const TITLE = "__DEN_TITLE__";
const SERVER_WS = "den-server";
export const UNDO_MS = 10_000;

export const MAX_PANES = 4;

export const LAYOUTS = ["focus", "tabs", "tile"];
const PHONE = "(max-width: 720px)";
const MAX_NAME = 40;
const REFRESH_MS = 5_000;

const BY = ["need", "project", "mine", "group", "standing"];

const st = {
  root: null,
  seenNow: new Map(),
  loadFailed: false,
  restarts: new Map(),
  restartRun: null,
  restartWait: null,
  drag: null,
  reorderStopped: false,
  reorderBand: null,
  reconnect: reconnectOptions(undefined),
  projects: null,
  projectsAt: 0,
  scope: "all",
  groupsRead: null,
  groupsAt: 0,
  by: savedBy(),
  scopeLabel: "",
  data: null,
  signedOut: false,
  open: [],
  panes: new Map(),
  fresh: new Set(),
  timer: null,
  xterm: null,
  xtermFails: 0,
  csrf: null,
  docWired: false,
  layout: "focus",
  cur: null,
  side: new Set(),
  focusOnOpen: null,
  focusSoon: null,
  focusIfIdle: false,
  claimOnOpen: false,
  picked: false,
  keyPane: null,
  hiddenOpen: [],
  switchedFrom: null,
  helpersOpen: new Set(),
  helpersShown: 3,
  standingOpen: new Set(),
  standingHistory: {},
  editorOpen: "none",
  deep: null,
};

function savedBy() {
  try {
    const v = localStorage.getItem("den-agents-by");
    return BY.includes(v) ? v : "need";
  } catch {
    return "need";
  }
}

const rowOf = (id) => st.data?.sessions?.find((s) => s.id === id) ?? null;

const restartKey = (ws, id) => `${ws}\0${id}`;

const agentPath = (r, verb) =>
  `/api/workspaces/${encodeURIComponent(r.workspace)}/agents/${encodeURIComponent(r.agent)}/${verb}`;

const agd = {
  r: null,
  opener: null,
  el: null,
  scrim: null,
  det: null,
  release: null,
};

export {
  BY,
  CLI,
  MAX_NAME,
  PHONE,
  REFRESH_MS,
  SERVER_WS,
  TITLE,
  agd,
  agentPath,
  api,
  esc,
  restartKey,
  rowOf,
  st,
  t,
};
