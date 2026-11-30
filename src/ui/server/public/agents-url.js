import { paintSub } from "/agents-list.js";
import { LAYOUTS, MAX_PANES, PHONE, rowOf, st } from "/agents-core.js";

export function layoutFromUrl(search) {
  const l = new URLSearchParams(search).get("layout");
  return LAYOUTS.includes(l) ? l : null;
}

const phone = () => !!window.matchMedia?.(PHONE).matches;

function shownLayout() {
  return phone() ? "tabs" : st.layout;
}

function visibleIds() {
  const l = shownLayout();
  if (l === "tile") return [...st.open];
  if (!st.open.includes(st.cur)) st.cur = st.open.at(-1) ?? null;
  if (l === "tabs") return st.cur ? [st.cur] : [];
  return st.open.filter((id) => id === st.cur || st.side.has(id));
}

export function openFromUrl(search) {
  const raw = new URLSearchParams(search).get("open") ?? "";
  const ids = [];
  for (const id of raw.split(",").map((s) => s.trim())) {
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids.slice(-MAX_PANES);
}

export function deepLinkOf(pathname, search) {
  const m = /^\/p\/([^/]+)\/agents\/([^/]+)\/?$/.exec(pathname || "");
  if (!m) return null;
  let ws, agent;
  try {
    ws = decodeURIComponent(m[1]);
    agent = decodeURIComponent(m[2]);
  } catch {
    return null;
  }
  const q = new URLSearchParams(search || "");
  const context = q.get("context");
  q.delete("context");
  q.set("agent", agent);
  q.set("ws", ws);
  return { ws, agent, context, href: `/agents?${q.toString()}` };
}

const PAGE =
  typeof document !== "undefined" &&
  document.getElementById?.("den-shell")?.dataset?.page === "terminal"
    ? "terminal"
    : "agents";

const OPEN_KEY = PAGE === "terminal" ? "den-terminals-open" : "den-agents-open";

function rememberedOpen() {
  try {
    return openFromUrl(`?open=${localStorage.getItem(OPEN_KEY) ?? ""}`);
  } catch {
    return [];
  }
}

const SHELL_USED_KEY = "den-shell-used";

function shellUsed() {
  try {
    const v = JSON.parse(localStorage.getItem(SHELL_USED_KEY) ?? "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

const linkedAgentAsked = () =>
  new URLSearchParams(location.search).has("agent");

const urlWorkspace = () => {
  const q = new URLSearchParams(location.search);
  return q.get("project") || q.get("ws");
};

function viewWorkspaces() {
  return pickedWorkspace() ? [pickedWorkspace()] : (st.data?.workspaces ?? []);
}

function pickedWorkspace() {
  const all = st.data?.workspaces ?? [];
  const ws = urlWorkspace();
  if (ws) return ws;
  if (st.scope && st.scope !== "all" && all.includes(st.scope)) return st.scope;
  return null;
}


function markShellUsed(id) {
  const r = rowOf(id);
  if (r?.kind !== "session") return;
  const was = shellUsed();
  if (typeof was[id] === "number" && Date.now() - was[id] < 1000) return;
  const live = new Set((st.data?.sessions ?? []).map((x) => x.id));
  const used = {};
  for (const [k, v] of Object.entries(was))
    if (live.has(k) && typeof v === "number") used[k] = v;
  used[id] = Date.now();
  try {
    localStorage.setItem(SHELL_USED_KEY, JSON.stringify(used));
  } catch {
    /* empty */
  }
}

function writeUrl() {
  try {
    localStorage.setItem(
      OPEN_KEY,
      [...new Set([...st.hiddenOpen, ...st.open])].join(","),
    );
  } catch {
    /* empty */
  }
  const u = new URL(location.href);
  if (st.open.length) u.searchParams.set("open", st.open.join(","));
  else u.searchParams.delete("open");
  if (st.open.length > 1 && st.open.includes(st.cur))
    u.searchParams.set("front", st.cur);
  else u.searchParams.delete("front");
  u.searchParams.set("layout", st.layout);
  u.searchParams.delete("start");
  u.searchParams.delete("folder");
  u.searchParams.delete("service");
  u.searchParams.delete("agent");
  u.searchParams.delete("terminal");
  u.searchParams.delete("fresh");
  const s = u.searchParams.toString().replace(/%2C/gi, ",");
  history.replaceState(history.state, "", u.pathname + (s ? `?${s}` : ""));
  paintSub();
}

export { OPEN_KEY, PAGE, SHELL_USED_KEY, linkedAgentAsked, markShellUsed, phone, pickedWorkspace, rememberedOpen, shellUsed, shownLayout, urlWorkspace, viewWorkspaces, visibleIds, writeUrl };
