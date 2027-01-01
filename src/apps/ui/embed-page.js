import { makeComposer } from "/agent-composer.js";
import { sayError } from "/say-error.js";

let cfg = {};
try {
  cfg = JSON.parse(document.getElementById("den-embed")?.textContent ?? "");
} catch {
  cfg = {};
}
const ORIGINS = Array.isArray(cfg.origins)
  ? cfg.origins.filter((o) => typeof o === "string" && o)
  : [];
const LIMITS = {
  bytes: Number(cfg.limits?.context_max_bytes) || 256 * 1024,
  url: Number(cfg.limits?.url_max_chars) || 8192,
};

export function originListed(origin, list) {
  return typeof origin === "string" && origin !== "" && list.includes(origin);
}

const MESSAGES = window.denMessages ?? {};
const LANG = document.documentElement.lang || "en";
function t(key, vars) {
  const s = MESSAGES[LANG]?.[key] ?? MESSAGES.en?.[key] ?? key;
  return String(s).replace(/\{(\w+)\}/g, (m, k) =>
    vars && vars[k] != null ? String(vars[k]) : m,
  );
}

const $ = (id) => document.getElementById(id);
const framed = window.parent !== window;
let host = null;
let key = null;
let agent = null;
let popup = null;
let composer = null;
let connecting = null;
let pending = [];

function post(msg) {
  if (host) window.parent.postMessage(msg, host);
}

function state(text, tone) {
  const el = $("emb-state");
  if (!el) return;
  el.textContent = text;
  el.hidden = !text;
  if (tone) el.dataset.tone = tone;
  else delete el.dataset.tone;
}

function failed(code, message) {
  state(t("emb.failed", { e: message }), "err");
  post({ type: "den:error", code, message });
}

let lastHeight = 0;
function sendSize() {
  const height = Math.ceil(document.documentElement.scrollHeight);
  if (!host || height === lastHeight) return;
  lastHeight = height;
  post({ type: "den:size", height });
}

function needSignin() {
  key = null;
  state(t("emb.signinWhy"));
  const b = $("emb-signin");
  if (!b) return;
  b.hidden = false;
  b.onclick = () => {
    const q = new URLSearchParams({
      project: cfg.project,
      agent: cfg.agent,
      origin: host,
    });
    popup = window.open(
      `/embed/connect?${q}`,
      "den-embed-connect",
      "popup,width=520,height=640",
    );
  };
  post({
    type: "den:error",
    code: "signin_required",
    message: t("emb.signinWhy"),
  });
}

async function readJson(r) {
  try {
    return await r.json();
  } catch {
    return {};
  }
}

function connect() {
  connecting ??= (async () => {
    state(t("emb.connecting"));
    try {
      const s = await fetch("/api/session", {
        credentials: "omit",
        headers: { accept: "application/json" },
      });
      const sj = s.ok ? await readJson(s) : {};
      if (!sj.csrf) return needSignin();
      const r = await fetch("/api/embed/keys", {
        method: "POST",
        credentials: "omit",
        headers: { "content-type": "application/json", "x-den-csrf": sj.csrf },
        body: JSON.stringify({
          project: cfg.project,
          agent: cfg.agent,
          origin: host,
        }),
      });
      const j = await readJson(r);
      if (r.status === 401) return needSignin();
      if (!r.ok) return failed(j.code || "failed", j.error || `${r.status}`);
      gotKey(j);
    } catch (err) {
      failed("failed", err?.message || String(err));
    } finally {
      connecting = null;
    }
  })();
  return connecting;
}

function gotKey(j) {
  if (typeof j?.key !== "string" || !j.agent) return;
  key = j.key;
  agent = j.agent;
  $("emb-signin").hidden = true;
  $("emb-name").textContent = agent.name || agent.id;
  const open = $("emb-open");
  open.href = `/p/${encodeURIComponent(agent.project)}/agents/${encodeURIComponent(agent.id)}`;
  open.hidden = false;
  if (!composer) {
    composer = makeComposer({ t, name: agent.name || agent.id, send });
    $("emb-composer").append(composer.el);
    for (const p of pending) composer.addContext(p);
    pending = [];
  }
  state("");
  post({
    type: "den:connected",
    agent: { id: agent.id, project: agent.project, name: agent.name },
  });
  sendSize();
}

async function say(body) {
  return fetch("/api/embed/say", {
    method: "POST",
    credentials: "omit",
    headers: { "content-type": "application/json", "x-den-embed-key": key },
    body: JSON.stringify(body),
  });
}

async function send({ button, ...body }) {
  if (!key) await connect();
  if (!key) throw new Error(t("emb.signinWhy"));
  let r = await say(body);
  if (r.status === 401) {
    key = null;
    await connect();
    if (!key) throw new Error(t("emb.signinWhy"));
    r = await say(body);
  }
  const j = await readJson(r);
  if (!r.ok) {
    post({ type: "den:error", code: j.code || "failed", message: j.error });
    const failed = new Error(j.error || `${r.status}`);
    failed.code = j.code;
    throw sayError(failed, agent.name || agent.id, t);
  }
  post({ type: "den:sent" });
}

export function htmlText(html) {
  const doc = new DOMParser().parseFromString(String(html), "text/html");
  for (const el of doc.querySelectorAll("script, style, noscript, template"))
    el.remove();
  for (const el of doc.querySelectorAll(
    "br, p, div, li, tr, h1, h2, h3, h4, h5, h6",
  ))
    el.append(doc.createTextNode("\n"));
  return (doc.body?.textContent ?? "")
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function sizeOf(v) {
  try {
    return new TextEncoder().encode(JSON.stringify(v)).length;
  } catch {
    return Infinity;
  }
}

function isWeb(url) {
  if (typeof url !== "string" || url.length > LIMITS.url) return false;
  try {
    const u = new URL(url);
    return (u.protocol === "http:" || u.protocol === "https:") && !!u.host;
  } catch {
    return false;
  }
}

function refuse(code, message, extra = {}) {
  state(message, "err");
  post({ type: "den:error", code, message, ...extra });
}

function onContext(d) {
  const size = sizeOf(d);
  if (size > LIMITS.bytes)
    return refuse(
      "context_too_large",
      t("emb.tooLarge", {
        size: Math.ceil(size / 1024),
        max: Math.floor(LIMITS.bytes / 1024),
      }),
      { size, limit: LIMITS.bytes },
    );
  for (const k of ["title", "text", "html"])
    if (d[k] !== undefined && typeof d[k] !== "string")
      return refuse("context_shape", t("emb.badShared"));
  if (!isWeb(d.url)) return refuse("context_url", t("emb.badUrl"));
  const page = {
    url: d.url,
    title: d.title ?? "",
    text: d.text ?? (d.html ? htmlText(d.html) : ""),
  };
  state("");
  if (composer) composer.addContext(page);
  else pending = [...pending.filter((p) => p.url !== page.url), page].slice(-5);
  sendSize();
}

window.addEventListener("message", (e) => {
  if (popup && e.source === popup) {
    if (e.origin === location.origin && e.data?.type === "den:key")
      gotKey(e.data);
    return;
  }
  if (!framed || e.source !== window.parent) return;
  if (!originListed(e.origin, ORIGINS)) return;
  if (host && e.origin !== host) return;
  const d = e.data;
  if (!d || typeof d !== "object") return;
  if (d.type === "den:context") {
    if (host && e.origin === host) onContext(d);
    return;
  }
  if (d.type === "den:hello") {
    if (!host) {
      host = e.origin;
      void connect();
    } else if (agent)
      post({
        type: "den:connected",
        agent: { id: agent.id, project: agent.project, name: agent.name },
      });
  }
});

if (typeof ResizeObserver === "function")
  new ResizeObserver(sendSize).observe(document.body);

if (!framed) state(t("emb.notFramed"));
else
  for (const o of ORIGINS)
    window.parent.postMessage({ type: "den:ready", version: 1 }, o);
