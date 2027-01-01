import { t } from "/agents-core.js";
import { formatTime } from "/kit/time.js";
import { refit } from "/agents-term.js";
import { safeMarkdown } from "/safe-markdown.js";
import { sayError } from "/say-error.js";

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

const DID = {
  Read: "read",
  Edit: "changed",
  MultiEdit: "changed",
  NotebookEdit: "changed",
  Write: "changed",
  Bash: "ran",
};

function steps(items) {
  const d = node("details", "agread-steps");
  d.dataset.agread = "steps";
  d.dataset.id = items[0].id;
  const seen = { read: new Set(), changed: new Set(), ran: new Set() };
  for (const i of items) {
    const k = DID[i.tool];
    if (k) seen[k].add(k === "ran" ? i.id : i.text);
  }
  const did = Object.entries(seen)
    .map(([k, all]) => [k, all.size])
    .filter(([, count]) => count);
  for (const [k, count] of did) d.dataset[k] = String(count);
  d.dataset.steps = String(items.length);
  const said = did
    .map(([k, count]) => t(`ag.read.did.${k}`, { n: count }))
    .join(", ");
  d.append(
    node(
      "summary",
      "",
      [t("ag.read.steps", { n: items.length }), said]
        .filter(Boolean)
        .join(" · "),
    ),
  );
  for (const i of items)
    d.append(node("div", "agread-step", `${i.tool} ${i.text}`));
  return d;
}

const LINE_MAX = 80;
const FROM = {
  hub: "ag.read.from.hub",
  den: "ag.read.from.den",
  summary: "ag.read.from.summary",
  unknown: "ag.read.unknown",
};

const WHY = {
  "could-not-confirm": "ag.read.why.unconfirmed",
  "agent-removed": "ag.read.why.removed",
  "agent-not-resumable": "ag.read.why.notResumable",
  "agent-replaced": "ag.read.why.replaced",
  "no-route": "ag.read.why.noRoute",
  expired: "ag.read.why.expired",
  declined: "ag.read.why.declined",
  "taken-back": "ag.read.why.takenBack",
};

const clock = (at) => formatTime(new Date(at).toISOString(), { style: "time" });

function folded(i) {
  const kind = i.from?.kind ?? "unknown";
  const d = node("details", "agread-in");
  d.dataset.from = kind;
  d.dataset.id = i.id;
  const all = i.text.split("\n")[0];
  const first =
    all.length > LINE_MAX ? `${all.slice(0, LINE_MAX - 1)}…` : all;
  const line = node("span", "agread-first");
  if (kind === "agent")
    line.append(
      node("b", "", t("ag.read.from.agent", { name: i.from.name })),
      ` ${first}`,
    );
  else if (kind === "summary")
    line.textContent = i.at
      ? `${t(FROM[kind])} · ${clock(i.at)}`
      : t(FROM[kind]);
  else line.textContent = `${t(FROM[kind] ?? FROM.unknown)} ${first}`;
  const summary = node("summary", "");
  summary.append(line);
  d.append(summary, node("div", "agread-full", i.text));
  return d;
}

function stateLine(view, m) {
  const state = m.state === "handed" ? "waiting" : m.state;
  const line = node("p", "agread-state");
  line.dataset.agread = "state";
  line.dataset.state = state;
  if (state === "failed") {
    if (m.reason) line.dataset.why = m.reason;
    line.textContent = WHY[m.reason]
      ? t("ag.read.state.failedWhy", { why: t(WHY[m.reason]) })
      : t("ag.read.state.failed");
    if (!m.redacted) line.append(againButton(view, m));
  } else
    line.textContent = t(
      state === "delivered"
        ? "ag.read.state.delivered"
        : state === "sent-not-confirmed"
          ? "ag.read.state.unconfirmed"
          : "ag.read.state.waiting",
    );
  return line;
}

function againButton(view, m) {
  const b = node("button", "den-btn agread-again", t("ag.read.again"));
  b.type = "button";
  b.dataset.agread = "again";
  b.addEventListener("click", async () => {
    const { url, agent } = view;
    await window.denShell.busyAction(
      "send-message",
      (headers) =>
        window.denShell
          .api(
            "POST",
            url.replace(/conversation$/, "say"),
            { text: m.text },
            { headers },
          )
          .catch((e) => {
            throw sayError(e, agent, t);
          }),
      { button: b, vars: { name: agent }, toastFast: false },
    );
  });
  return b;
}

function bubble(view, m, withState) {
  const d = node("div", "agread-you");
  d.dataset.agread = "you";
  d.dataset.id = m.id;
  const box = node("div", "agread-bubble");
  const words = node("span", "agread-words", m.text);
  words.dataset.agread = "words";
  box.append(node("span", "agread-sr", t("ag.read.from.you")), words);
  d.append(box);
  if (withState && m.state) d.append(stateLine(view, m));
  return d;
}

function message(view, i, lastDone) {
  if (i.kind === "incoming")
    return i.from?.kind === "you"
      ? bubble(view, i, i.state !== "delivered" || i === lastDone)
      : folded(i);
  const d = node("div", "agread-said");
  d.dataset.agread = "said";
  d.dataset.id = i.id;
  d.append(safeMarkdown(i.text));
  return d;
}

function handoffLine(i) {
  const d = folded(i);
  d.dataset.agread = "handoff";
  d.querySelector(".agread-first").textContent = t("ag.read.from.handoff");
  return d;
}

function freshMark(view) {
  const mark = node(
    "p",
    "agread-mark",
    t("ag.read.fresh", { time: clock(view.freshAt) }),
  );
  mark.dataset.agread = "fresh";
  return [mark, node("p", "agread-quiet", t("ag.read.freshNote"))];
}

function blocks(view, items) {
  const lastDone = items.findLast(
    (i) => i.from?.kind === "you" && i.state === "delivered",
  );
  const fromStart = view.older === null && !!view.freshAt;
  const handoff =
    fromStart && view.handoff && items[0]?.from?.kind === "den"
      ? items[0]
      : null;
  const out = fromStart ? freshMark(view) : [];
  let run = [];
  const flush = () => {
    if (run.length) out.push(steps(run));
    run = [];
  };
  for (const i of items)
    if (i.kind === "tool") run.push(i);
    else {
      flush();
      out.push(i === handoff ? handoffLine(i) : message(view, i, lastDone));
    }
  flush();
  for (const m of view.pending) out.push(bubble(view, m, true));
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
    ...(items.length || view.pending.length
      ? blocks(view, items)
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
  for (const i of items) view.items.set(i.id, i);
  view.items = new Map([...view.items].sort(byPlace));
}

export function showTerminal(p, on) {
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
  p.el.insertBefore(why, p.composer?.el ?? p.el.querySelector(".agto"));
  p.read = {
    box,
    why,
    items: new Map(),
    pending: [],
    older: null,
    terminal: false,
  };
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
    merge(view, page.items);
    draw(view, false);
  }
  view.loadingOlder = false;
}

function holdSend(p) {
  const form = p.el.querySelector("form");
  if (!form || form === p.read.form) return;
  p.read.form = form;
  form.addEventListener(
    "submit",
    (e) => {
      if (!p.read.lost) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
}

function setLost(p, lost) {
  const view = p.read;
  if (!lost && !view.lost) return;
  holdSend(p);
  const send = p.el.querySelector('form button[type="submit"]');
  if (send) send.disabled = lost;
  if (lost) {
    if (!view.line) {
      view.line = node(
        "p",
        "agread-lost",
        view.readAt
          ? t("ag.read.lost", {
              time: formatTime(new Date(view.readAt).toISOString(), {
                style: "time",
              }),
            })
          : t("ag.read.lostNow"),
      );
      view.line.dataset.agread = "lost";
      view.line.setAttribute("role", "status");
      p.el.insertBefore(view.line, view.form ?? null);
      refit(p);
    }
  } else {
    view.line?.remove();
    view.line = null;
    refit(p);
  }
  p.el.toggleAttribute("data-lost", lost);
  view.lost = lost;
}

async function load(p) {
  const view = p.read;
  const page = await api(view.url).catch((e) => {
    if (!p.closed && (e?.network || e?.status >= 502)) setLost(p, true);
    return null;
  });
  if (p.closed || !page) return;
  view.readAt = Date.now();
  setLost(p, false);
  view.why.textContent = page.supported
    ? ""
    : t("ag.read.cant", { runtime: view.runtime });
  oneLineBox(p);
  if (!page.supported) {
    p.el.removeAttribute("data-reading");
    view.toggle?.remove();
    return;
  }
  const first = !view.loaded;
  view.loaded = true;
  if (first) view.older = page.older;
  view.freshAt = page.freshAt;
  view.handoff = page.handoff;
  merge(view, page.items);
  view.pending = page.pending ?? [];
  const seen = JSON.stringify([
    [...view.items.values()].map((i) => [i.id, i.state]),
    view.pending,
  ]);
  const changed = seen !== view.seen;
  view.seen = seen;
  if (!view.terminal) p.el.setAttribute("data-reading", "");
  paintToggle(p);
  if (first || changed) draw(view, first);
}

function tick(p) {
  clearTimeout(p.read.timer);
  if (p.closed || !p.el.isConnected) return;
  p.read.timer = setTimeout(async () => {
    if (!document.hidden && p.el.offsetParent) {
      await load(p);
      p.read.onTick?.();
    }
    tick(p);
  }, EVERY_MS);
}

export function paintReading(r, p) {
  if (!p.read) start(p);
  p.read.runtime = r.runtimeLabel || r.runtime;
  p.read.agent = r.agent;
  const url = urlOf(r);
  if (p.read.url !== url) {
    p.read.url = url;
    void load(p).then(() => tick(p));
  } else if (p.read.loaded) paintToggle(p);
}

const CSS = `
.agread,.agread-why,.agread-lost,.phs{display:none}
@media (pointer:coarse) and (max-width:480px){
.pane[data-reading] .agread{display:block;grid-row:2;grid-column:1;min-height:0;overflow-y:auto;overflow-x:hidden;background:var(--bg);padding:12px 16px;font-size:16px;line-height:1.5;overflow-wrap:anywhere}
.pane[data-reading] .term{grid-row:2;grid-column:1;visibility:hidden;pointer-events:none}
.pane .agread-why:not(:empty){display:block;margin:0;padding:8px 12px;font:14px/1.4 var(--sans);color:var(--muted);background:var(--surface);border-top:1px solid var(--border)}
.pane .agread-lost{display:block;margin:0;padding:8px 12px;font-size:14px;line-height:1.4;border-top:1px solid var(--border);background:color-mix(in srgb,var(--warn) 12%,var(--surface))}
.agread pre,.agread-wide{overflow-x:auto;max-width:100%;font-size:14px}
.agread pre{white-space:pre;overflow-wrap:normal;padding:8px;border:1px solid var(--border);border-radius:6px}
.agread table{border-collapse:collapse}
.agread th,.agread td{border:1px solid var(--border);padding:4px 8px;white-space:nowrap}
.agread-mark{display:flex;align-items:center;gap:8px;font-size:13px;color:var(--muted)}
.agread-mark::before,.agread-mark::after{content:"";flex:1;border-top:1px solid var(--border)}
.agread-quiet{font-size:14px;color:var(--muted);text-align:center}
.agread details{margin:0 0 12px}
.agread details+details{margin-top:-12px}
.agread details+details>summary{border-top:0}
.agread summary{min-height:44px;display:flex;align-items:center;gap:8px;list-style:none;border-block:1px solid var(--border);font-size:14px;color:var(--muted)}
.agread summary::-webkit-details-marker{display:none}
.agread summary::before{content:"›";font-size:18px;width:10px;flex:none}
.agread details[open]>summary::before{transform:rotate(90deg)}
.agread-step,.agread-full{font-size:14px;color:var(--muted);white-space:pre-wrap}
.agread-full{font-size:15px;color:var(--text);padding:8px 0 4px 18px}
.agread-first{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.agread-first b{color:var(--text);font-weight:600}
.agread-bubble{margin:16px 0 16px auto;max-width:88%;width:fit-content;background:color-mix(in srgb,var(--accent) 16%,var(--surface));border-radius:14px 14px 4px 14px;padding:9px 13px;white-space:pre-wrap}
.agread-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.agread-state{display:flex;justify-content:flex-end;align-items:center;gap:8px;margin:-10px 2px 16px;font-size:13px;color:var(--muted)}
.agread-state[data-state="failed"]{color:var(--bad)}
.agread .agread-again{min-height:44px;min-width:44px}
body[data-phone-agent] #agr .pane .bar2 :is(.agback,[data-act="more"]){position:relative;min-width:44px}
body[data-phone-agent] #agr .pane .agc.agc-phone > .agc-in{min-height:44px}
body[data-phone-agent] #agr .pane .agc.agc-phone{padding-left:12px;padding-right:8px}
body[data-phone-agent] #agr .pane .bar2 :is(.den-pc,.den-dot,.agtile,.sep,.wsn,.rt){display:none}
body[data-phone-agent] #agr .pane .bar2 .where{font-family:var(--sans)}
body[data-phone-agent] #agr .pane .phs{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--muted);white-space:nowrap}
.phdot{width:9px;height:9px;flex:none;border-radius:50%;background:var(--accent)}
.phs[data-attn="needs"] .phdot{background:var(--warn)}
.phs[data-attn="done"] .phdot{background:var(--ok)}
.phs:is([data-attn="idle"],[data-attn="stopped"]) .phdot,.pane[data-lost] .phs .phdot{background:none;border:1.5px solid var(--muted)}
.phs [data-ph-lost],.pane[data-lost] .phs [data-ph-word]{display:none}
.pane[data-lost] .phs [data-ph-lost]{display:inline}
body[data-phone-agent]:has(#agr .pane[data-lost]) [data-banner="net"]{display:none}
body[data-phone-agent] #agr .pane .bar2 :is([data-act="more"],.agread-toggle:not([aria-pressed="true"])){border:0;background:none}
body[data-phone-agent] #agr .pane .agc.agc-phone > .agc-in{height:44px;padding:9px 12px;line-height:24px;border-radius:12px}
body[data-phone-agent] #agr .pane .agc-in::placeholder{color:var(--muted);opacity:1}
body[data-phone-agent] #agr .pane .agc.agc-phone .agc-send{min-height:44px;align-self:flex-end;font-size:16px;font-weight:600}
body[data-phone-agent] #agr .pane[data-pc] .bar2{border-bottom:1px solid var(--border)}
body[data-phone-agent] #agr .pane .agc-send{position:relative}
body[data-phone-agent] #agr .pane :is(.agback,[data-act="more"],.agc-send)::after{content:"";position:absolute;left:0;right:0;height:44px;top:50%;translate:0 -50%}
body[data-phone-agent] #agr .pane .agc-send::after{top:auto;bottom:-2px;translate:none}
body[data-phone-agent] .pane .bar2 .x > .agread-toggle[data-read]{display:inline-flex;align-items:center;justify-content:center;min-width:44px;min-height:44px}
}
`;

const style = node("style", "", CSS);
document.head.append(style);
