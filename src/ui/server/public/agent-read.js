import { t } from "/agents-core.js";
import { refit } from "/agents-term.js";
import { safeMarkdown } from "/safe-markdown.js";

const EVERY_MS = 3000;
const AT_END_PX = 40;

const api = (url) =>
  window.denShell.api("GET", url, undefined, { quiet: true });

const node = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

const urlOf = (r) =>
  `/api/workspaces/${encodeURIComponent(r.workspace)}/agents/${encodeURIComponent(r.agent)}/conversation`;

function steps(items) {
  const d = node("details", "agread-steps");
  d.dataset.agread = "steps";
  d.dataset.id = items[0].id;
  d.append(node("summary", "", t("ag.read.steps", { n: items.length })));
  for (const i of items)
    d.append(node("div", "agread-step", `${i.tool} ${i.text}`));
  return d;
}

function message(i) {
  if (i.kind === "incoming") {
    const d = node("details", "agread-in");
    const first = i.text.split("\n")[0].slice(0, 80);
    d.append(node("summary", "", `${t("ag.read.unknown")} ${first}`));
    d.append(node("div", "agread-full", i.text));
    d.dataset.id = i.id;
    return d;
  }
  const d = node("div", "agread-said");
  d.dataset.agread = "said";
  d.dataset.id = i.id;
  d.append(safeMarkdown(i.text));
  return d;
}

function blocks(items) {
  const out = [];
  let run = [];
  const flush = () => {
    if (run.length) out.push(steps(run));
    run = [];
  };
  for (const i of items)
    if (i.kind === "tool") run.push(i);
    else {
      flush();
      out.push(message(i));
    }
  flush();
  return out;
}

const atEnd = (box) =>
  box.scrollHeight - box.scrollTop - box.clientHeight < AT_END_PX;

function draw(view, keepEnd) {
  const { box } = view;
  const end = keepEnd || atEnd(box);
  const fromEnd = box.scrollHeight - box.scrollTop;
  const open = new Set(
    [...box.querySelectorAll("details[open]")].map((d) => d.dataset.id),
  );
  const items = [...view.items.values()];
  box.replaceChildren(
    ...(items.length
      ? blocks(items)
      : [node("p", "agread-empty", t("ag.read.empty"))]),
  );
  for (const d of box.querySelectorAll("details"))
    d.open = open.has(d.dataset.id);
  box.scrollTop = end ? box.scrollHeight : box.scrollHeight - fromEnd;
}

const order = (id) => id.split(".").map(Number);
const byPlace = ([a], [b]) => {
  const [x, i] = order(a);
  const [y, j] = order(b);
  return x - y || i - j;
};

function merge(view, items) {
  const before = view.items.size;
  for (const i of items) view.items.set(i.id, i);
  view.items = new Map([...view.items].sort(byPlace));
  return view.items.size !== before;
}

function showTerminal(p, on) {
  const view = p.read;
  view.terminal = on;
  p.el.toggleAttribute("data-reading", !on);
  view.toggle?.setAttribute("aria-pressed", String(on));
  if (on) refit(p);
  else draw(view, true);
}

function oneLineBox(p) {
  const ta = p.el.querySelector(".agc-in");
  if (!ta || ta.rows === 1) return;
  ta.rows = 1;
  const grow = () => {
    ta.style.height = "";
    ta.style.height = `${ta.scrollHeight + ta.offsetHeight - ta.clientHeight}px`;
  };
  ta.addEventListener("input", grow);
  p.el
    .querySelector("form")
    ?.addEventListener("submit", () => setTimeout(grow));
}

function paintToggle(p) {
  const view = p.read;
  const bar = p.el.querySelector("[data-pane-bar]");
  if (!bar || (view.toggle && bar.contains(view.toggle))) return;
  const b = node("button", "den-btn agread-toggle", ">_");
  b.type = "button";
  b.dataset.read = "terminal";
  b.setAttribute("aria-label", t("ag.read.terminal"));
  b.setAttribute("aria-pressed", String(view.terminal));
  b.addEventListener("click", () => showTerminal(p, !view.terminal));
  const more = bar.querySelector('[data-act="more"]');
  if (more) more.before(b);
  else bar.append(b);
  view.toggle = b;
}

function start(p) {
  const box = node("div", "agread");
  box.dataset.agread = "box";
  box.tabIndex = 0;
  box.setAttribute("aria-label", t("ag.read.label"));
  const why = node("p", "agread-why");
  why.dataset.agread = "why";
  const term = p.el.querySelector("[data-term]");
  term.before(box);
  term.append(why);
  p.read = { box, why, items: new Map(), older: null, terminal: false };
  const bar = p.el.querySelector("[data-pane-bar]");
  new MutationObserver(() => {
    if (p.read.toggle && p.el.hasAttribute("data-reading")) paintToggle(p);
  }).observe(bar, { childList: true, subtree: true });
  box.addEventListener("scroll", () => {
    if (box.scrollTop < AT_END_PX) void loadOlder(p);
  });
}

async function loadOlder(p) {
  const view = p.read;
  if (view.loadingOlder || view.older === null || !view.url) return;
  view.loadingOlder = true;
  const page = await api(`${view.url}?before=${view.older}`).catch(() => null);
  if (page?.supported) {
    view.older = page.older;
    if (merge(view, page.items)) draw(view, false);
  }
  view.loadingOlder = false;
}

async function load(p) {
  const view = p.read;
  const page = await api(view.url).catch(() => null);
  if (p.closed || !page) return;
  view.why.textContent = page.supported
    ? ""
    : t("ag.read.cant", { runtime: view.runtime });
  if (!page.supported) {
    p.el.removeAttribute("data-reading");
    view.toggle?.remove();
    return;
  }
  const first = !view.loaded;
  view.loaded = true;
  if (first) view.older = page.older;
  const changed = merge(view, page.items);
  if (!view.terminal) p.el.setAttribute("data-reading", "");
  oneLineBox(p);
  paintToggle(p);
  if (first || changed) draw(view, first);
}

function tick(p) {
  clearTimeout(p.read.timer);
  if (p.closed || !p.el.isConnected) return;
  p.read.timer = setTimeout(async () => {
    if (!document.hidden && p.el.offsetParent) await load(p);
    tick(p);
  }, EVERY_MS);
}

export function paintReading(r, p) {
  if (!p.read) start(p);
  p.read.runtime = r.runtime;
  const url = urlOf(r);
  if (p.read.url !== url) {
    p.read.url = url;
    void load(p).then(() => tick(p));
  } else if (p.read.loaded) paintToggle(p);
}

const CSS = `
.agread,.agread-why{display:none}
@media (pointer:coarse) and (max-width:480px){
.pane[data-reading] .agread{display:block;grid-row:2;grid-column:1;min-height:0;overflow-y:auto;overflow-x:hidden;padding:8px 12px;font-size:16px;line-height:1.5;overflow-wrap:anywhere}
.pane[data-reading] .term{grid-row:2;grid-column:1;visibility:hidden;pointer-events:none}
.pane:not([data-reading]) .term:has(.agread-why:not(:empty)){grid-template-rows:minmax(0,1fr) auto}
.pane:not([data-reading]) .agread-why:not(:empty){display:block;margin:0;padding:8px 12px;color:var(--muted)}
.agread pre,.agread-wide{overflow-x:auto;max-width:100%;font-size:14px}
.agread pre{white-space:pre;overflow-wrap:normal;padding:8px;border:1px solid var(--border);border-radius:6px}
.agread table{border-collapse:collapse}
.agread th,.agread td{border:1px solid var(--border);padding:4px 8px;white-space:nowrap}
.agread summary{min-height:44px;display:flex;align-items:center;color:var(--muted)}
.agread-step,.agread-full{font-size:14px;color:var(--muted);white-space:pre-wrap}
body[data-phone-agent] #agr .pane .bar2 :is(.agback,[data-act="more"]){position:relative;min-width:44px}
body[data-phone-agent] #agr .pane[data-reading] .agc.agc-phone > .agc-in{min-height:44px}
body[data-phone-agent] #agr .pane .agc-send{position:relative}
body[data-phone-agent] #agr .pane :is(.agback,[data-act="more"],.agc-send)::after{content:"";position:absolute;left:0;right:0;height:44px;top:50%;translate:0 -50%}
body[data-phone-agent] #agr .pane .agc-send::after{top:auto;bottom:-2px;translate:none}
body[data-phone-agent] .pane .bar2 .x > .agread-toggle[data-read]{display:inline-flex;align-items:center;justify-content:center;min-width:44px;min-height:44px}
}
`;

const style = node("style", "", CSS);
document.head.append(style);
