
import {
  buildScopeMenuModel,
  PROJECT_COLOURS_KEY,
} from "/workspace-picker.js";
import { initAppearance } from "/appearance.js";
import DenUI from "/page-kit/ui/den-kit.js";
import { copyText, ensureWhatsNew } from "/kit/whatsnew.js";
import { buildRow, healthCycle, paintGate, shellHealth } from "/health-fit.js";
import { initTopbar, paintChecking, paintStatus } from "./topbar.js";
import { initBell } from "/bell.js";
import { initPhoneMenu } from "./phone-menu.js";
import { initAlerts } from "/alerts.js";
import { registerDenSettings } from "../../settings/ui/settings-registry.js";
import { initServicePanel } from "/svc-panel.js";
import { restartDen } from "/updates/ui/restart-den.js";

const t = (key, vars) =>
  typeof window !== "undefined" && window.denShell?.t
    ? window.denShell.t(key, vars)
    : key;

export {
  askSudo,
  problemCards,
  problemFix,
  setServiceRunner,
  sudoRun,
  takePendingAction,
} from "./topbar.js";
export { buildRow } from "/health-fit.js";

void initAppearance();
if (typeof window !== "undefined")
  (window.denShellQueue = window.denShellQueue || []).push((sh) => {
    if (sh?.registerSetting) registerDenSettings(sh);
  });
if (typeof document !== "undefined") initBell();
if (typeof document !== "undefined") initAlerts();
if (
  typeof document !== "undefined" &&
  document.head &&
  !document.querySelector('link[rel="manifest"]')
) {
  const l = document.createElement("link");
  l.rel = "manifest";
  l.href = "/site.webmanifest";
  document.head.appendChild(l);
}
if (typeof document !== "undefined")
  initTopbar({
    refreshHealth: (env, opts) => refreshHealth(env, opts),
    healthEnv: () => healthEnv(),
    storeOpenLog: (repo, service, env) => storeOpenLog(repo, service, env),
  });
if (typeof document !== "undefined") initPhoneMenu();
if (typeof document !== "undefined")
  initServicePanel({
    currentEnv: () => currentEnv(),
    refreshHealth: (env, opts) => refreshHealth(env, opts),
  });

const _healthPoll = { visible: 5, hidden: 60 };
let _healthPollRead = null;
function _readHealthPoll() {
  if (apiOff()) return Promise.resolve();
  _healthPollRead ??= fetch("/api/settings", { headers: { accept: "json" } })
    .then((r) => (r.ok ? r.json() : null))
    .then((s) => {
      const hp = s?.health_poll;
      if (Number.isFinite(hp?.visible)) _healthPoll.visible = hp.visible;
      if (Number.isFinite(hp?.hidden)) _healthPoll.hidden = hp.hidden;
      const ml = s?.menu_load?.timeout_ms;
      if (Number.isFinite(ml) && ml > 0) _scopeLoadMs = ml;
    })
    .catch(() => {});
  return _healthPollRead;
}
export function healthPollMs(hidden = document.hidden) {
  return (hidden ? _healthPoll.hidden : _healthPoll.visible) * 1000;
}
function _hiddenQuery() {
  return document.hidden ? "&hidden=1" : "";
}

let _healthAcc = new Map();
let _healthAccGen = -1;
let _healthPaintGen = -1;
let pollTimer = null;
let pollGen = 0;


const LS_ENV = "__DEN_CLI__-env";
let _envReady = null;

export function envReady() {
  if (_envReady) return _envReady;
  _envReady = (async () => {
    const sel = document.getElementById("env-sel");
    const envs = apiOff()
      ? ["local"]
      : await fetch("/api/environments")
          .then((r) => r.json())
          .then((v) => (Array.isArray(v) ? v : ["local"]))
          .catch(() => ["local"]);
    if (!sel) return envs;
    const esc = (s) =>
      String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    sel.innerHTML = envs
      .map((e) => `<option value="${esc(e)}">${esc(e)}</option>`)
      .join("");
    let saved = null;
    try {
      saved = localStorage.getItem(LS_ENV);
    } catch {}
    if (saved && envs.includes(saved)) sel.value = saved;
    window.denShell?.syncEnv?.();
    sel.addEventListener("change", () => {
      try {
        localStorage.setItem(LS_ENV, sel.value);
      } catch {}
    });
    return envs;
  })();
  return _envReady;
}
if (typeof document !== "undefined" && document.getElementById?.("env-sel"))
  void envReady();

export function currentEnv() {
  return document.getElementById("env-sel")?.value ?? "local";
}

export function healthEnv() {
  return (
    document.getElementById("den-shell")?.dataset?.healthEnv || currentEnv()
  );
}


const LS_CHANGELOG_SEEN = "__DEN_CLI__-changelog-seen";

window.openChangelog = function () {
  DenUI.whatsNew.open();
};

window.closeChangelog = function () {
  DenUI.whatsNew.close();
};

export function copyToClipboard(text) {
  return copyText(text);
}

async function inAgentView() {
  try {
    const r = await fetch("/api/session", { cache: "no-store" });
    return !!(await r.json())?.view;
  } catch {
    return false;
  }
}

export async function initChangelog() {
  if (apiOff()) return;
  ensureWhatsNew();
  const entries = await DenUI.whatsNew.load();
  const latest = entries[0];
  let info = null;
  try {
    info = await fetch("/api/server-info").then((r) => r.json());
  } catch {
    /* empty */
  }
  const label = DenUI.version.label(info?.version ?? null, entries);
  if (label) DenUI.version.set(label);

  let lastSeen = null;
  try {
    lastSeen = localStorage.getItem(LS_CHANGELOG_SEEN);
  } catch {}

  if (info?.fresh === true) {
    if (latest?.version)
      try {
        localStorage.setItem(LS_CHANGELOG_SEEN, latest.version);
      } catch {}
    return;
  }

  if (latest?.version && lastSeen !== latest.version) {
    const look = await inAgentView();
    DenUI.version.unread(true);
    if (!look) window.openChangelog();
  }
}


let _cliConfig = null;

function configInvalid() {
  return window.denShell?.configInvalid?.() === true;
}

function apiOff() {
  return window.denShell?.apiOff?.() === true;
}

async function getDenConfig() {
  if (_cliConfig) return _cliConfig;
  if (configInvalid()) return { environments: ["local"] };
  try {
    _cliConfig = await fetch("/api/__DEN_CLI__/config").then((r) => r.json());
  } catch {
    _cliConfig = {
      environments: ["local"],
    };
  }
  return _cliConfig;
}

export async function applyDenConfig() {
  const config = await getDenConfig();
  _renderOrgCrumb(config.org);
  const localEnabled = config.environments?.includes("local") ?? true;
  if (!localEnabled) {
    document
      .querySelectorAll(".den-rail a[href='/local-dev']")
      .forEach((el) => {
        el.style.display = "none";
      });
  }
  return config;
}

function _renderOrgCrumb(org) {
  if (window.denShell?.setOrg?.(org)) return;
  const h1 = document.querySelector(".den-top .den-title, header h1");
  if (!h1 || !org?.title || document.getElementById("org-crumb")) return;
  const crumb = document.createElement("span");
  crumb.id = "org-crumb";
  crumb.title = t("org.titleId", { title: org.title, id: org.id });
  crumb.style.cssText =
    "font-size:12px;font-weight:600;color:var(--text);" +
    "white-space:nowrap;flex-shrink:0;display:flex;align-items:center;gap:8px";
  crumb.textContent = org.title;
  const sep = document.createElement("span");
  sep.textContent = "›";
  sep.style.cssText = "color:var(--muted);font-weight:400";
  crumb.appendChild(sep);
  h1.parentNode.insertBefore(crumb, h1);
}


let _apps = null;
let _appsAt = 0;
async function _loadApps() {
  if (_apps && Date.now() - _appsAt < 30_000) return _apps;
  if (configInvalid()) return _apps ?? [];
  try {
    const r = await fetch("/api/applications", {
      signal: AbortSignal.timeout(5_000),
    });
    if (r.ok) {
      _apps = (await r.json()).applications ?? [];
      _appsAt = Date.now();
    }
  } catch {
    /* empty */
  }
  return _apps ?? [];
}

export function groupReposByApplication(repos, apps) {
  const appOf = new Map();
  for (const a of apps || [])
    for (const r of a.repos || []) if (!appOf.has(r)) appOf.set(r, a);
  const out = [];
  const seen = new Set();
  for (const a of apps || []) {
    const members = repos.filter((r) => appOf.get(r) === a);
    if (!members.length) continue;
    members.forEach((r) => seen.add(r));
    out.push({ app: a.source === "declared" ? a : null, repos: members });
  }
  const rest = repos.filter((r) => !seen.has(r));
  if (rest.length) out.push({ app: null, repos: rest });
  return out;
}


export async function initWorkspacePill() {
  _watchProjectColours();
  await _renderScopeMenu();
}

let _coloursWatched = false;
function _watchProjectColours() {
  if (_coloursWatched || typeof window === "undefined") return;
  _coloursWatched = true;
  const again = () => void _renderScopeMenu();
  window.addEventListener("den:project-colours", again);
  window.addEventListener("storage", (e) => {
    if (e.key === PROJECT_COLOURS_KEY) again();
  });
}

export async function refreshWorkspacePill() {
  await _renderScopeMenu();
}

const SCOPE_RETRY_FIRST_MS = 1_000;
const SCOPE_RETRY_MAX_MS = 30_000;
let _scopeLoadMs = 8_000;

function fetchWithin(url, ms, parse) {
  const ctl =
    typeof AbortController === "function" ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), ms) : null;
  return fetch(url, ctl ? { signal: ctl.signal } : undefined)
    .then(parse)
    .finally(() => {
      if (timer) clearTimeout(timer);
    });
}
let _scopeShown = false;
let _scopeRetryMs = 0;
let _scopeRetry = null;

export function nextScopeRetryMs(ms) {
  return ms ? Math.min(ms * 2, SCOPE_RETRY_MAX_MS) : SCOPE_RETRY_FIRST_MS;
}

function _scopeFailed(sh) {
  if (!_scopeShown) sh.setWorkspaces(null);
  if (_scopeRetry) return;
  _scopeRetryMs = nextScopeRetryMs(_scopeRetryMs);
  _scopeRetry = setTimeout(() => {
    _scopeRetry = null;
    _renderScopeMenu();
  }, _scopeRetryMs);
}

if (typeof window !== "undefined") {
  window.addEventListener?.("pagehide", () => {
    if (_scopeRetry) clearTimeout(_scopeRetry);
    _scopeRetry = null;
  });
  window.addEventListener?.("pageshow", (e) => {
    if (e.persisted && !_scopeShown) _renderScopeMenu();
  });
}

async function _renderScopeMenu() {
  const sh = window.denShell;
  if (!sh?.setWorkspaces || configInvalid()) return;
  try {
    const [data, scope] = await Promise.all([
      fetchWithin("/api/workspaces", _scopeLoadMs, (r) => r.json()),
      fetchWithin("/api/scope", _scopeLoadMs, (r) =>
        r.ok ? r.json() : null,
      ).catch(() => null),
    ]);
    sh.setWorkspaces({
      ...buildScopeMenuModel(
        pageScope(scope, data),
        data,
        t,
        document.documentElement.lang || undefined,
      ),
      onSelect: _switchScope,
    });
    _scopeShown = true;
    _scopeRetryMs = 0;
  } catch {
    _scopeFailed(sh);
  }
}

const WS_URL_PAGES = new Set(["/graph", "/agents"]);

function pageScope(scope, data) {
  if (!WS_URL_PAGES.has(location.pathname)) return scope;
  const q = new URLSearchParams(location.search);
  const ws = q.get("project") || q.get("ws");
  const active = Array.isArray(data?.active)
    ? data.active
    : data?.active
      ? [data.active]
      : [];
  return ws && active.includes(ws) ? { ...scope, scope: ws } : scope;
}

function followScopeInUrl(value) {
  const u = new URL(location.href);
  if (
    !WS_URL_PAGES.has(location.pathname) &&
    !u.searchParams.has("ws") &&
    !u.searchParams.has("project")
  )
    return;
  u.searchParams.delete("ws");
  if (value === "all") u.searchParams.delete("project");
  else u.searchParams.set("project", value);
  history.replaceState(history.state, "", u.pathname + u.search + u.hash);
}

async function _switchScope(value, focus, inView) {
  if (value !== "all" && value !== focus && !(await _setFocus(value))) return;
  if (inView) {
    followScopeInUrl(value);
    location.reload();
    return;
  }
  try {
    // busy-ok: picked from the scope menu, which has closed; the page reloads
    await window.denShell.api("POST", "/api/scope", { scope: value });
  } catch (err) {
    if (err?.denApi) {
      err.message = t("ws.viewFailed", { msg: err.message });
      window.denShell.errorToast(err);
    } else window.denShell?.toast?.(t("ws.viewFailed", { msg: err.message }));
    return;
  }
  followScopeInUrl(value);
  location.reload();
}

export async function switchView(name) {
  const scope = await fetch("/api/scope")
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  await _switchScope(name, scope?.focus ?? null, false);
}

async function _setFocus(name) {
  try {
    // busy-ok: the same menu pick, before the view is stored
    await window.denShell.api("POST", "/api/workspaces", {
      name,
      action: "focus",
    });
  } catch (err) {
    if (err?.denApi) {
      err.message = t("ws.focusFailed", { msg: err.message });
      window.denShell.errorToast(err);
    } else window.denShell?.toast?.(t("ws.focusFailed", { msg: err.message }));
    return false;
  }
  return true;
}


export async function initHealth() {
  await Promise.all([envReady(), _readHealthPoll()]);
  if (configInvalid()) return;
  const env = healthEnv();
  const gen = ++pollGen;
  await renderHealth(env, gen);
  schedulePoll(env, gen);
}

export async function refreshHealth(env, { force = false } = {}) {
  const gen = ++pollGen;
  clearTimeout(pollTimer);
  if (configInvalid()) return;
  if (env !== _healthEnvPainted) paintChecking();
  await renderHealth(env, gen, force);
  schedulePoll(env, gen);
}

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && pollGen > 0) {
    refreshHealth(healthEnv());
  }
});

function schedulePoll(env, gen) {
  if (gen !== pollGen) return;
  if (configInvalid()) return;
  clearTimeout(pollTimer);
  pollTimer = setTimeout(async () => {
    try {
      await renderHealth(env, gen);
    } finally {
      schedulePoll(env, gen);
    }
  }, healthPollMs());
}

async function renderHealth(env, gen = pollGen, force = false) {
  await _loadApps();
  const seed = gen === _healthAccGen ? [..._healthAcc] : [];
  _healthAccGen = gen;
  await healthCycle({
    seed,
    gate: _healthGate,
    stream: (onResult) => _streamHealth(env, force, onResult),
    fetchAll: () =>
      fetch(
        `/api/health?env=${env}${force ? "&refresh=1" : ""}${_hiddenQuery()}`,
        {
          signal: AbortSignal.timeout(10_000),
        },
      )
        .then((r) => r.json())
        .catch(() => null),
    last: () => (_healthPaintGen === gen ? _healthAcc : null),
    paint: (m) => {
      _healthAcc = m;
      _healthPaintGen = gen;
      _paintHealth(env, _sortHealth([...m.values()]));
    },
    current: () => gen === pollGen,
  });
}
const _healthGate = paintGate();
let _healthEnvPainted = null;

function _sortHealth(results) {
  return results.sort(
    (a, b) =>
      (a.idx ?? Number.MAX_SAFE_INTEGER) - (b.idx ?? Number.MAX_SAFE_INTEGER) ||
      a.repo.localeCompare(b.repo) ||
      String(a.service).localeCompare(String(b.service)),
  );
}

function _streamHealth(env, force, onResult) {
  return new Promise((resolve) => {
    let es;
    let got = false;
    const broken = () => (got ? "partial" : "none");
    const guard = setTimeout(() => {
      try {
        es?.close();
      } catch {}
      resolve(broken());
    }, 15_000);
    const done = (ok) => {
      clearTimeout(guard);
      try {
        es?.close();
      } catch {}
      resolve(ok);
    };
    try {
      es = new EventSource(
        `/api/health/stream?env=${encodeURIComponent(env)}${force ? "&refresh=1" : ""}${_hiddenQuery()}`,
      );
    } catch {
      clearTimeout(guard);
      return resolve("none");
    }
    es.onmessage = (e) => {
      let msg;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      if (msg.type === "result") {
        got = true;
        onResult(msg.result);
      } else if (msg.type === "done") {
        done("done");
      } else if (msg.type === "error") {
        done(broken());
      }
    };
    es.onerror = () => done(broken());
  });
}

function _paintHealth(env, results) {
  const shown = results.filter((r) => r.inView !== false);
  const repos = [...new Set(shown.map((r) => r.repo))];
  const groups = groupReposByApplication(repos, _apps);
  const row = buildRow(shown, groups);
  window.denShell?.setState(shellHealth(row));
  _healthEnvPainted = env;
  paintStatus({ row, groups, env });

  document.dispatchEvent(
    new CustomEvent("__DEN_CLI__:health-update", { detail: results }),
  );
}


const LS_OPEN_LOGS = "__DEN_CLI__-open-logs";

export function initLogBadge() {
  _updateBadgeFromStorage();
  window.addEventListener("storage", (e) => {
    if (e.key === LS_OPEN_LOGS) _updateBadgeFromStorage();
  });
}

function _updateBadgeFromStorage() {
  try {
    const logs = JSON.parse(localStorage.getItem(LS_OPEN_LOGS) || "[]");
    const count = Array.isArray(logs) ? logs.length : 0;
    window.denShell?.setState({ openLogs: count });
  } catch {
    window.denShell?.setState({ openLogs: 0 });
  }
}

export function storeOpenLog(repo, service, env) {
  try {
    const logs = JSON.parse(localStorage.getItem(LS_OPEN_LOGS) || "[]");
    const filtered = logs.filter(
      (l) => !(l.repo === repo && l.service === service),
    );
    filtered.push({ repo, service, env });
    localStorage.setItem(LS_OPEN_LOGS, JSON.stringify(filtered));
    _updateBadgeFromStorage();
  } catch {
    /* empty */
  }
}

export function computePrimaryByRepo(svcList) {
  const primary = new Map();
  const rank = new Map();
  for (const s of Array.isArray(svcList) ? svcList : []) {
    const r = s.isEntrypoint ? 2 : s.service === s.repo ? 1 : 0;
    if (!primary.has(s.repo) || r > (rank.get(s.repo) ?? -1)) {
      primary.set(s.repo, s.address);
      rank.set(s.repo, r);
    }
  }
  return primary;
}


const SERVER_INFO_POLL_MS = 12_000;
let _lastServerInfo = null;

function _renderStalePill(info) {
  if (!info || !info.stale) {
    DenUI.version.waiting(null);
    return;
  }
  DenUI.version.waiting({
    label: t("stale.label"),
    action: t("stale.restart"),
    title: t("stale.title", { cli: "__DEN_CLI__" }),
    name: t("stale.aria"),
    onClick: _requestRestart,
  });
}

async function _fetchServerInfo() {
  try {
    return await fetch("/api/server-info", {
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    }).then((r) => r.json());
  } catch {
    return null;
  }
}

async function _staleTick() {
  if (apiOff()) return;
  const info = await _fetchServerInfo();
  if (info && info.pid != null) _lastServerInfo = info;
  _renderStalePill(info);
  if (info && "engineStale" in info)
    window.denShell?.setEngine?.({
      stale: info.engineStale === true,
      loaded: info.loaded?.version ?? null,
      onDisk: info.onDisk?.version ?? null,
    });
  setTimeout(_staleTick, SERVER_INFO_POLL_MS);
}

async function _requestRestart() {
  const info = await restartDen({
    before: _lastServerInfo,
    from: "update-pill",
  });
  if (info) {
    _lastServerInfo = info;
    _renderStalePill(info);
  }
}

if (typeof document !== "undefined") {
  const _bootStaleWatch = () => _staleTick();
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", _bootStaleWatch);
  else _bootStaleWatch();
}
