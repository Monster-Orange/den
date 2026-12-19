import { formatTime, formatTitle } from "/kit/time.js";
import { bellPanelHtml } from "/kit/shell-html.js";
import { clickLike, hydrateBell } from "/kit/shell-client.js";
import { openPeek, peekOpen, peekRefresh, peekTarget } from "/peek.js";
import { rowActsHtml, runRowAct } from "/bell-row-acts.js";
import { agentLinks, multiClass, safeLink } from "/bell-links.js";

const POLL_MS = 5000;

const tr = (k, v) => window.denShell?.t?.(k, v) ?? k;
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

export function bellAgo(iso, now = Date.now()) {
  const ms = now - Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const m = Math.round(ms / 60000);
  if (m < 1) return tr("bell.now");
  if (m < 60) return tr("bell.min", { n: m });
  const h = Math.round(m / 60);
  if (h < 48) return tr("bell.h", { n: h });
  return formatTime(iso, { style: "date", now });
}

function focusKey(at) {
  if (!at?.dataset?.bell) return "";
  const rowId = at.closest?.(".den-bell-row")?.dataset.id;
  return (
    (rowId ? `.den-bell-row[data-id="${CSS.escape(rowId)}"] ` : "") +
    `[data-bell="${at.dataset.bell}"]` +
    (at.dataset.key ? `[data-key="${CSS.escape(at.dataset.key)}"]` : "") +
    (at.dataset.sw ? `[data-sw="${at.dataset.sw}"]` : "") +
    (at.dataset.ap ? `[data-ap="${CSS.escape(at.dataset.ap)}"]` : "") +
    (at.dataset.scope ? `[data-scope="${CSS.escape(at.dataset.scope)}"]` : "")
  );
}

function scopeLabel(scope, name) {
  if (scope === "workspace/den-server") return tr("bell.server");
  if (scope.startsWith("workspace/")) return scope.slice("workspace/".length);
  if (scope.startsWith("hub/")) {
    const project = name || scope.slice("hub/".length).split("/")[0];
    return project ? tr("bell.hub", { project }) : tr("bell.hubAll");
  }
  return scope;
}

function scopeDot(scope) {
  if (!scope.startsWith("workspace/")) return "";
  const pc =
    typeof window !== "undefined"
      ? window.denShell?.projectColour?.(scope.slice("workspace/".length))
      : null;
  return pc
    ? `<i class="den-pc" data-pc="${esc(pc)}" aria-hidden="true"></i>`
    : "";
}

const groupName = (g) =>
  g.subjects
    ?.flatMap((s) => s.items ?? [])
    .find((n) => typeof n.scopeName === "string" && n.scopeName)?.scopeName ??
  "";

function localVars(vars) {
  const since = vars?.since;
  if (typeof since !== "string" || Number.isNaN(Date.parse(since))) return vars;
  return { ...vars, since: formatTime(since) };
}

function heldWhat(vars) {
  const words = window.denApWhat;
  if (typeof vars?.action !== "string" || typeof words !== "function")
    return vars;
  let params = {};
  try {
    params = vars.params ? JSON.parse(String(vars.params)) : {};
  } catch {
    params = {};
  }
  return {
    ...vars,
    what: words({ action: vars.action, params, summary: vars.what }),
  };
}

function allowWhat(w) {
  const words = window.denApWhat;
  return typeof words === "function"
    ? String(words({ action: w.action, params: w.params, summary: w.what }))
    : String(w.what ?? w.action ?? "");
}

export function noteText(n) {
  const m = n?.msg;
  if (m && typeof m.key === "string" && /^bell\.m\./.test(m.key)) {
    const said = tr(m.key, heldWhat(localVars(m.vars ?? {})));
    if (said && said !== m.key) return said;
  }
  return n?.text ?? "";
}

export function noteSub(n) {
  const m = n?.msg;
  if (m?.key !== "bell.m.pick") return "";
  const said = tr("bell.pickBody", { n: m.vars?.n ?? 0 });
  return said && said !== "bell.pickBody" ? said : "";
}

const KIND_SWITCH = {
  waiting: "waiting",
  finished: "finished",
  answer: "hub",
  mention: "hub",
  decision: "pick",
  service: "release",
  shared: "shared",
};
export const switchOf = (kind) => KIND_SWITCH[kind] ?? "release";
const switchName = (sw) => tr(`set.notifications.${sw}`);
const SETTINGS = "/settings#notifications";
const LONG = 90;

function rowHtml(n, fold) {
  const link = safeLink(n.link);
  const peek = link ? peekTarget(n) : null;
  const text = noteText(n);
  const sub = noteSub(n);
  const long = n.msg?.key === "bell.m.asked" && text.length > LONG;
  const sw = switchOf(n.kind);
  const alert = !n.read && n.msg?.key === "bell.m.vschedFail";
  return (
    `<div class="den-bell-row${n.read ? " read" : ""}${fold?.rep ? " rep" : ""}${link ? " opens" : ""}${multiClass(n)}" data-id="${esc(n.id)}" data-kind="${esc(n.kind)}" data-read="${n.read ? "true" : "false"}"${alert ? ' role="alert"' : ""}>` +
    `<span class="den-dot ${n.read ? "off" : n.kind === "waiting" || alert ? "warn" : "ok"}" aria-hidden="true"></span>` +
    (link
      ? `<a href="${esc(link)}" data-bell="open"${peek ? ` data-peek="${esc(peek.agent)}"` : ""}${long ? ' class="den-bell-tw"' : ""}>${long ? `<span class="den-bell-t long">${esc(text)}</span>` : esc(text)}${sub ? `<span class="den-bell-sub">${esc(sub)}</span>` : ""}</a>`
      : `<span class="den-bell-t${long ? " long" : ""}">${esc(text)}</span>`) +
    (peek
      ? `<a href="${esc(link)}" class="den-bell-page" data-bell="page">${esc(tr(peek.workspace === "den-server" ? "bell.server" : "bell.openInAgents"))}</a>`
      : "") +
    (fold?.count > 1
      ? `<button type="button" class="den-bell-x" data-bell="fold" data-key="${esc(fold.key)}" aria-expanded="${fold.open}" aria-label="${esc(tr("bell.rep", { n: fold.count - 1 }))}">×${fold.count}</button>`
      : "") +
    rowActsHtml(n, tr, esc) +
    `<time datetime="${esc(n.at)}" title="${esc(formatTitle(n.at))}">${esc(bellAgo(n.at))}</time>` +
    (fold && !fold.rep && sw !== "waiting" && n.subject !== "record:coach:worth"
      ? `<button type="button" class="den-ib" data-bell="stop" data-sw="${esc(sw)}" title="${esc(tr("bell.stop"))}" aria-label="${esc(tr("bell.stop"))}">⊘</button>`
      : "") +
    agentLinks(n, esc) +
    `</div>`
  );
}

function subjectHtml(scope, s, ui) {
  const runs = new Map();
  for (const n of s.items) {
    const r = runs.get(n.kind);
    if (r) r.push(n);
    else runs.set(n.kind, [n]);
  }
  return [...runs.entries()]
    .map(([kind, items]) => {
      const key = JSON.stringify([scope, s.subject, kind]);
      const open = ui.folds.has(key);
      return (
        rowHtml(items[0], { key, count: items.length, open }) +
        (open
          ? items
              .slice(1)
              .map((n) => rowHtml(n, { rep: true }))
              .join("")
          : "")
      );
    })
    .join("");
}

function doneRowHtml(d, seen = false) {
  const link = safeLink(d.link);
  const text = tr("bell.doneRow", { name: d.name || d.agent });
  const where = d.server ? tr("ag.tag.server") : d.project || d.workspace || "";
  return (
    `<div class="den-bell-row" data-kind="${seen ? "seen-done" : "done"}" data-agent="${esc(d.agent)}">` +
    `<span class="den-dot ok" aria-hidden="true"></span>` +
    (link
      ? `<a href="${esc(link)}" data-bell="open-done">${esc(text)}<span class="den-bell-sub">${esc(seen ? tr("bell.seenSub", { where }) : where)}</span></a>`
      : `<span class="den-bell-t">${esc(text)}</span>`) +
    `<time datetime="${esc(d.at)}" title="${esc(formatTitle(d.at))}">${esc(bellAgo(d.at))}</time>` +
    `</div>`
  );
}

export function allowsOf(b) {
  return (b?.waiting ?? []).filter(
    (w) => w && w.kind === "allow" && typeof w.id === "string" && w.id,
  );
}

function allowRowHtml(w, open) {
  if (w.coach && typeof w.coach === "object") return coachRowHtml(w);
  const what = allowWhat(w);
  const text = w.agent
    ? tr("bell.ap.row", { name: w.agent, what })
    : w.claimedAs
      ? tr("bell.ap.rowClaimed", { name: w.claimedAs, what })
      : tr("bell.ap.rowAsk", { what });
  const waits =
    typeof w.since === "string" && typeof w.expiresAt === "string"
      ? tr("bell.ap.waits", {
          ago: bellAgo(w.since),
          time: formatTime(w.expiresAt),
        })
      : "";
  const lines = window.denApDetailLines?.(w) ?? [];
  const det = `den-bell-det-${w.id}`;
  const review = lines.length
    ? `<button type="button" class="den-bell-rv" data-bell="review" data-ap="${esc(w.id)}" aria-expanded="${open ? "true" : "false"}" aria-controls="${esc(det)}">${esc(tr(open ? "ap.hide" : "ap.review"))}</button>` +
      `<div class="den-bell-det" data-ap-det id="${esc(det)}"${open ? "" : " hidden"}>` +
      lines
        .map((l) => `<div class="den-bell-detl" data-ap-line>${esc(l)}</div>`)
        .join("") +
      `</div>`
    : "";
  return (
    `<div class="den-bell-row den-bell-allow" data-kind="allow" data-ap-row="${esc(w.id)}">` +
    `<span class="den-dot warn" aria-hidden="true"></span>` +
    `<span class="den-bell-t">${esc(text)}${waits ? `<span class="den-bell-sub">${esc(waits)}</span>` : ""}${review}</span>` +
    `<button type="button" class="den-btn primary" data-bell="allow" data-ap="${esc(w.id)}">${esc(tr("bell.ap.allow"))}</button>` +
    `<button type="button" class="den-btn" data-bell="deny" data-ap="${esc(w.id)}">${esc(tr("bell.ap.deny"))}</button>` +
    `</div>`
  );
}

function coachDot(b) {
  const button = globalThis.document?.getElementById("den-bell");
  if (!button) return;
  let dot = button.querySelector("[data-coach-dot]");
  if (!dot) {
    dot = document.createElement("span");
    dot.setAttribute("data-coach-dot", "");
    dot.setAttribute("aria-hidden", "true");
    button.append(dot);
  }
  dot.hidden =
    !(b?.coach ?? []).some((n) => !n.read) ||
    bellCountOf(b) + overrunsOf(b).length > 0;
}

export function bellCountOf(b) {
  return (b?.unread ?? 0) + (Array.isArray(b?.done) ? b.done.length : 0);
}

function coachRowHtml(w) {
  const c = w.coach;
  const kind = String(c.kind ?? "");
  const vars = { ...(c.vars ?? {}), persona: c.persona ?? "" };
  const row = (label, text) =>
    `<div class="den-bell-cr"><dt>${esc(tr(label))}</dt><dd>${esc(text)}</dd></div>`;
  return (
    `<div class="den-bell-row den-bell-allow den-bell-coach" data-kind="allow" data-bell-coach data-ap-row="${esc(w.id)}">` +
    `<span class="den-dot warn" aria-hidden="true"></span>` +
    `<span class="den-bell-t"><b>${esc(tr("bell.coach.asks", { persona: vars.persona }))}</b>` +
    `<span class="den-bell-sub">${esc(tr("bell.coach.from", { title: tr(`co.f.${kind}.t`, vars) }))}</span>` +
    `<dl class="den-bell-cdl">` +
    row("bell.coach.change", tr(`co.ap.change.${kind}`, vars)) +
    row("bell.coach.why", tr(`co.f.${kind}.why`, vars)) +
    row("bell.coach.rev", tr(`co.ap.rev.${kind}`, vars)) +
    `</dl></span>` +
    `<span class="den-bell-cb">` +
    `<button type="button" class="den-btn primary" data-bell="allow" data-ap="${esc(w.id)}">${esc(tr("bell.ap.allow"))}</button>` +
    `<button type="button" class="den-btn" data-bell="deny" data-ap="${esc(w.id)}">${esc(tr("bell.ap.deny"))}</button>` +
    `</span></div>`
  );
}

export function overrunsOf(b) {
  return (b?.waiting ?? []).filter(
    (w) => w && w.kind === "gate_overrun" && typeof w.id === "string" && w.id,
  );
}

function overrunRowHtml(w) {
  const text = tr("bell.go.row", {
    who: String(w.who ?? ""),
    kind: String(w.slot ?? ""),
    label: String(w.label ?? ""),
  });
  const sub =
    typeof w.since === "string"
      ? tr("bell.go.sub", {
          time: formatTime(w.since),
          est: Number(w.estimateMin) || 0,
          over: Number(w.overMin) || 0,
        })
      : "";
  return (
    `<div class="den-bell-row den-bell-allow" data-kind="gate_overrun" data-go-row="${esc(w.id)}">` +
    `<span class="den-dot warn" aria-hidden="true"></span>` +
    `<span class="den-bell-t">${esc(text)}${sub ? `<span class="den-bell-sub">${esc(sub)}</span>` : ""}</span>` +
    `<button type="button" class="den-btn" data-bell="gate-end" data-slot="${esc(w.id)}" data-label="${esc(String(w.label ?? ""))}">${esc(tr("bell.go.end"))}</button>` +
    `</div>`
  );
}

function overrunsHtml(list) {
  if (!list.length) return "";
  return (
    `<section data-scope="gate_overrun"><div class="den-bell-sc"><span>${esc(tr("bell.go.h"))}</span></div>` +
    list.map(overrunRowHtml).join("") +
    `</section>`
  );
}

async function endSlot(el) {
  const id = el.dataset.slot;
  if (!id) return;
  const shell = window.denShell;
  const run = (headers) =>
    shell.api("POST", "/api/gate-slots/end", { id }, { headers });
  try {
    const j = shell?.busyAction
      ? await shell.busyAction("gate-end", run, {
          button: el,
          vars: { name: el.dataset.label ?? "" },
        })
      : await run({});
    if (j) shell?.toast?.(tr("bell.go.ended"));
  } catch (err) {
    shell?.errorToast?.(err);
  }
}

function allowsHtml(allows, reviews = new Set()) {
  if (!allows.length) return "";
  return (
    `<section data-scope="allow"><div class="den-bell-sc"><span>${esc(tr("bell.ap.h"))}</span></div>` +
    allows.map((w) => allowRowHtml(w, reviews.has(w.id))).join("") +
    `</section>`
  );
}

function withoutAllowed(groups, allows) {
  if (!allows.length) return groups;
  const shown = new Set(allows.map((w) => `record:held-${w.id}`));
  return groups
    .map((g) => ({
      ...g,
      subjects: (g.subjects ?? []).filter((s) => !shown.has(s.subject)),
    }))
    .filter((g) => g.subjects.length);
}

function groupsHtml(groups, ui, needs = false) {
  return groups
    .map(
      (g) =>
        `<section data-scope="${esc(g.scope)}"><div class="den-bell-sc"><span>${scopeDot(g.scope)}${esc(scopeLabel(g.scope, groupName(g)))}</span>` +
        (!needs &&
        (ui?.busy === `scope:${g.scope}` ||
          g.subjects.some((s) => s.items.some((n) => !n.read)))
          ? `<button type="button" data-bell="scope" data-scope="${esc(g.scope)}"${ui?.busy === `scope:${g.scope}` ? " data-bell-held" : ui?.busy ? " disabled" : ""}>${esc(tr("bell.read"))}</button>`
          : "") +
        `</div>` +
        g.subjects.map((s) => subjectHtml(g.scope, s, ui)).join("") +
        `</section>`,
    )
    .join("");
}

function coachNoteHtml(n) {
  const link = safeLink(n.link);
  const v = n.msg?.vars ?? {};
  const title = v.kind
    ? tr(v.count === 1 ? "bell.coach.title.one" : "bell.coach.title", v)
    : noteText(n);
  const which =
    v.kind === "denials" && v.n === undefined ? "denials.any" : v.kind;
  const line = v.kind
    ? tr("bell.coach.biggest", { what: tr(`co.pg.title.${which}`, v) })
    : "";
  return (
    `<div class="den-bell-row opens${n.read ? " read" : ""}" data-coach-note data-id="${esc(n.id)}" data-kind="${esc(n.kind)}" data-read="${n.read ? "true" : "false"}">` +
    `<span class="den-dot ${n.read ? "off" : "ok"}" aria-hidden="true"></span>` +
    `<a href="${esc(link)}" data-bell="open"><b>${esc(title)}</b>${line ? `<span class="den-bell-sub">${esc(line)}</span>` : ""}</a>` +
    `<time datetime="${esc(n.at)}" title="${esc(formatTitle(n.at))}">${esc(bellAgo(n.at))}</time>` +
    `<a class="den-btn sm" href="${esc(link)}" data-bell="open" data-coach-open>${esc(tr("bell.coach.open"))}</a>` +
    `</div>`
  );
}

function askHtml(sw) {
  const kind = switchName(sw);
  return (
    `<div class="den-bell-ask" role="alertdialog" aria-labelledby="den-bell-askt" aria-describedby="den-bell-askb">` +
    `<p id="den-bell-askt"><b>${esc(tr("bell.askT", { kind }))}</b></p>` +
    `<p id="den-bell-askb">${esc(tr("bell.askB"))}</p>` +
    `<div><button type="button" class="den-btn primary" data-bell="ask-yes" data-sw="${esc(sw)}">${esc(tr("bell.askYes"))}</button>` +
    `<button type="button" class="den-btn" data-bell="ask-no">${esc(tr("bell.cancel"))}</button></div></div>`
  );
}

export function bellPanel(b, ui = {}) {
  const u = {
    folds: ui.folds ?? new Set(),
    reviews: ui.reviews ?? new Set(),
    older: !!ui.older,
    updates: !!ui.updates,
    ask: ui.ask,
    busy: ui.busy ?? null,
  };
  const allows = allowsOf(b);
  const groups = withoutAllowed(b?.groups ?? [], allows);
  const older = b?.older ?? { count: 0, groups: [] };
  const updates = b?.updates ?? { count: 0, unread: 0, groups: [] };
  const all = [...groups, ...(older.groups ?? []), ...(updates.groups ?? [])];
  const done = Array.isArray(b?.done) ? b.done : [];
  const seenDone = Array.isArray(b?.seenDone) ? b.seenDone : [];
  const attr = (what) =>
    u.busy === what ? " data-bell-held" : u.busy ? " disabled" : "";
  const actions =
    (u.busy === "all" ||
    b?.unread ||
    updates.unread ||
    b?.coach?.some((n) => !n.read)
      ? `<button type="button" data-bell="all"${attr("all")}>${esc(tr("bell.markAll"))}</button>`
      : "") +
    (u.busy === "clear" ||
    all.some((g) => g.subjects.some((s) => s.items.some((n) => n.read)))
      ? `<button type="button" data-bell="clear"${attr("clear")}>${esc(tr("bell.clearRead"))}</button>`
      : "");
  const panel = {
    title: tr("bell.title"),
    titleId: "den-bell-h",
    actions,
    lead:
      (u.ask ? askHtml(u.ask) : "") + (b?.coach ?? []).map(coachNoteHtml).join(""),
  };
  const off = (b?.off ?? []).map(switchName);
  const updatesHtml = updates.count
    ? `<button type="button" class="den-bell-older den-bell-updates" data-bell="updates" aria-expanded="${u.updates}">${esc(tr("bell.updates", { n: updates.count }))}</button>` +
      (u.updates ? groupsHtml(updates.groups ?? [], u) : "")
    : "";
  if (
    !allows.length &&
    !overrunsOf(b).length &&
    !groups.length &&
    !older.count &&
    !updates.count &&
    !done.length &&
    !seenDone.length
  ) {
    if (b?.coach?.length)
      return { ...panel, body: "<div></div>" };
    return {
      ...panel,
      items: [],
      empty: {
        text: tr("bell.empty"),
        more:
          (off.length
            ? `<p>${esc(tr("bell.notShown", { kinds: off.join(tr("bell.sep")) }))}</p>`
            : "") +
          `<p><a href="${SETTINGS}" data-bell="settings">${esc(tr("bell.settings"))}</a></p>`,
      },
    };
  }
  return {
    ...panel,
    sections: {
      needs:
        allowsHtml(allows, u.reviews) +
        overrunsHtml(overrunsOf(b)) +
        groupsHtml(groups, u, true),
      ...(done.length
        ? { done: done.map((d) => doneRowHtml(d)).join("") }
        : {}),
      earlier:
        seenDone.map((d) => doneRowHtml(d, true)).join("") +
        updatesHtml +
        (older.count
          ? `<button type="button" class="den-bell-older" data-bell="older" aria-expanded="${u.older}">${esc(tr("bell.older", { d: b.foldDays ?? 7, n: older.count }))}</button>` +
            (u.older ? groupsHtml(older.groups ?? [], u) : "")
          : ""),
    },
  };
}

export function bellHtml(b, ui = {}) {
  return bellPanelHtml(bellPanel(b, ui));
}

let last = null;

async function load() {
  try {
    const r = await fetch("/api/notifications", {
      headers: { accept: "application/json" },
    });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

async function post(path, body) {
  try {
    // busy-ok: Mark read and Clear hold their button in paint()
    await window.denShell?.api?.("POST", path, body);
    return true;
  } catch (err) {
    window.denShell?.errorToast?.(err);
    return false;
  }
}

function scopeRead(b, scope) {
  let marked = 0;
  const f = (n) => {
    if (n.scope !== scope || n.read) return n;
    marked++;
    return { ...n, read: true };
  };
  const taken = () => {
    const k = marked;
    marked = 0;
    return k;
  };
  const groups = eachItem(b.groups, f);
  const fromNeeds = taken();
  const upd = b.updates ?? { count: 0, unread: 0, groups: [] };
  const updGroups = eachItem(upd.groups, f);
  const fromUpdates = taken();
  const old = b.older ?? { count: 0, groups: [] };
  return {
    ...b,
    unread: Math.max(0, (b.unread ?? 0) - fromNeeds),
    groups,
    updates: {
      ...upd,
      groups: updGroups,
      unread: Math.max(0, (upd.unread ?? 0) - fromUpdates),
    },
    older: { ...old, groups: eachItem(old.groups, f) },
  };
}

function eachItem(groups, f) {
  return (groups ?? [])
    .map((g) => ({
      ...g,
      subjects: g.subjects
        .map((sub) => ({
          ...sub,
          items: sub.items.map((n) => f(n, g)).filter(Boolean),
        }))
        .filter((sub) => sub.items.length),
    }))
    .filter((g) => g.subjects.length);
}

export function bellAfter(b, what, scope) {
  if (!b) return b;
  if (what === "scope") return scopeRead(b, scope);
  const f =
    what === "all"
      ? (n) => (n.read ? n : { ...n, read: true })
      : (n) => (n.read ? null : n);
  const count = (gs) =>
    gs.reduce(
      (k, g) => k + g.subjects.reduce((j, sub) => j + sub.items.length, 0),
      0,
    );
  const groups = eachItem(b.groups, f);
  const upd = b.updates ?? { count: 0, unread: 0, groups: [] };
  const updGroups = eachItem(upd.groups, f);
  const old = b.older ?? { count: 0, groups: [] };
  const oldGroups = eachItem(old.groups, f);
  return {
    ...b,
    unread: what === "all" ? 0 : b.unread,
    groups,
    updates: {
      ...upd,
      groups: updGroups,
      unread: what === "all" ? 0 : upd.unread,
      count: what === "clear" ? count(updGroups) : upd.count,
    },
    older: {
      ...old,
      groups: oldGroups,
      count: what === "clear" ? count(oldGroups) : old.count,
    },
  };
}

async function decideHeld(el, decision) {
  const id = el.dataset.ap;
  if (!id) return;
  const btns = el
    .closest(".den-bell-row")
    ?.querySelectorAll("button[data-ap]") ?? [el];
  for (const b of btns) b.disabled = true;
  const again = () => {
    for (const b of btns) b.disabled = false;
  };
  const shell = window.denShell;
  const path = `/api/approvals/${encodeURIComponent(id)}/decide`;
  const run = (headers) => shell.api("POST", path, { decision }, { headers });
  let j = null;
  try {
    j = shell?.busyAction
      ? await shell.busyAction(`decide-${decision}`, run, {
          button: el,
          toastFast: false,
        })
      : await run({});
  } catch (err) {
    shell?.errorToast?.(err);
    again();
    return;
  }
  if (!j) return again();
  const res = j.result;
  if (decision === "allow" && res && res.ok === false)
    shell?.toast?.(tr("bell.ap.failed", { error: res.error || "?" }));
  else
    shell?.toast?.(
      tr(decision === "allow" ? "bell.ap.done" : "bell.ap.denied", {
        what: j.summary ?? "",
      }),
    );
  if (decision === "allow" && res && res.ok !== false)
    window.dispatchEvent(
      new CustomEvent("den:approval-done", {
        detail: { id, action: j.action, result: res },
      }),
    );
}

export function initBell(doc = document) {
  const btn = doc.getElementById("den-bell");
  if (!btn || btn.dataset.wired) return;
  if (window.denShell?.apiOff?.() === true) {
    btn.hidden = true;
    return;
  }
  btn.dataset.wired = "1";
  const ui = {
    folds: new Set(),
    reviews: new Set(),
    older: false,
    updates: false,
    ask: null,
    busy: null,
  };
  let lost = "";
  const bell = hydrateBell(btn, {
    lang: () => window.denShell?.lang?.() ?? "en",
    panel: () => ({
      ...bellPanel(last ?? { groups: [], unread: 0 }, ui),
      foot: doc.defaultView?.denShell?.reportFoot?.() ?? "",
    }),
    onOpen: () => void refresh(),
    onClose: () => {
      ui.ask = null;
      lost = "";
    },
    onEscape: () => {
      if (!ui.ask) return false;
      const sw = ui.ask;
      ui.ask = null;
      paint();
      pop.querySelector(`[data-bell="stop"][data-sw="${sw}"]`)?.focus?.();
      return true;
    },
  });
  const pop = bell.el;
  let heldBtn = null;
  let letGo = null;
  const loose = () => {
    const a = doc.activeElement;
    return !a || a === doc.body || a === doc.documentElement;
  };
  doc.addEventListener("focusin", (e) => {
    const t = e.target;
    if (t === doc.body || t === doc.documentElement) return;
    if (lost && !pop.contains(t)) lost = "";
  });
  const paint = () => {
    const at = doc.activeElement;
    const keep = pop.contains(at) ? focusKey(at) : "";
    bell.paint();
    const b = ui.busy ? pop.querySelector("[data-bell-held]") : null;
    const dropped =
      b && b === heldBtn && b.getAttribute("aria-busy") !== "true";
    if (b !== heldBtn || dropped) {
      letGo?.();
      heldBtn = b;
      letGo = b ? (window.denShell?.holdDots?.(b) ?? null) : null;
    }
    const want = keep || (lost && loose() ? lost : "");
    if (!want) return;
    const el = pop.querySelector(want);
    if (el) {
      el.focus?.();
      lost = "";
    } else if (loose()) lost = want;
  };
  let asked = 0;
  let drawn = 0;
  const refresh = async () => {
    const n = ++asked;
    const b = await load();
    if (!b || ui.busy || n < drawn) return;
    drawn = n;
    last = b;
    bell.setCount(bellCountOf(b) + overrunsOf(b).length);
    coachDot(b);
    if (bell.isOpen()) paint();
    if (peekOpen()) peekRefresh(b);
  };
  const itemOf = (id) => {
    for (const part of [last, last?.older, last?.updates])
      for (const g of part?.groups ?? [])
        for (const s of g.subjects ?? [])
          for (const n of s.items ?? []) if (n.id === id) return n;
    return null;
  };
  const peekTargetOf = (rowEl) => {
    const n = itemOf(rowEl?.dataset.id);
    return n ? peekTarget(n) : null;
  };
  const openPeekFrom = async (target, el, id) => {
    const h = await openPeek(target, {
      opener: el,
      bell: () => last,
    });
    void h?.handle?.closed?.then(() => {
      if (!bell.isOpen() || pop.contains(doc.activeElement)) return;
      pop
        .querySelector(
          `.den-bell-row[data-id="${CSS.escape(id ?? "")}"] a[data-bell="open"]`,
        )
        ?.focus?.();
    });
  };
  pop.addEventListener("click", async (e) => {
    const el = e.target.closest("[data-bell]");
    if (!el) {
      const a = e.target
        .closest(".den-bell-row")
        ?.querySelector('a[data-bell="open"], a[data-bell="open-done"]');
      if (a) clickLike(a, e);
      return;
    }
    const what = el.dataset.bell;
    if (what === "settings" || what === "screen") return;
    if (what === "open" || what === "page" || what === "open-done") {
      const rowEl = el.closest("[data-id]");
      const id = rowEl?.dataset.id;
      const agent = el.closest("[data-agent]")?.dataset.agent;
      const peek =
        what === "open" &&
        el.dataset.peek &&
        !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button);
      const target = peek ? peekTargetOf(rowEl) : null;
      if (target) e.preventDefault();
      const [path, body] =
        what === "open-done"
          ? ["/api/notifications/looking", agent ? { agents: [agent] } : null]
          : [
              "/api/notifications/read",
              target
                ? { subject: `agent:${target.agent}`, seen: true }
                : id
                  ? { id }
                  : null,
            ];
      // busy-ok: marked in the background as the link opens
      if (body)
        void fetch(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
          keepalive: true,
        }).catch(() => {});
      if (target) void openPeekFrom(target, el, id);
      return;
    }
    e.preventDefault();
    if (what === "gate-end") {
      await endSlot(el);
      await refresh();
      return;
    }
    if (await runRowAct(what, el)) {
      await refresh();
      return;
    }
    if (what === "review") {
      const id = el.dataset.ap;
      if (id && !ui.reviews.delete(id)) ui.reviews.add(id);
      paint();
      return;
    }
    if (what === "allow" || what === "deny") {
      await decideHeld(el, what);
      await refresh();
      return;
    }
    if (what === "all" || what === "clear" || what === "scope") {
      if (ui.busy || !last) return;
      const before = last;
      const scope = el.dataset.scope;
      ui.busy = what === "scope" ? `scope:${scope}` : what;
      last = bellAfter(last, what, scope);
      bell.setCount((last.unread ?? 0) + overrunsOf(last).length);
      coachDot(last);
      paint();
      const ok = await post(
        what === "clear"
          ? "/api/notifications/clear"
          : "/api/notifications/read",
        what === "all" ? { all: true } : what === "scope" ? { scope } : {},
      );
      ui.busy = null;
      if (!ok) {
        last = before;
        bell.setCount((last.unread ?? 0) + overrunsOf(last).length);
        coachDot(last);
      }
      paint();
      if (ok) await refresh();
      return;
    } else if (what === "fold" || what === "older" || what === "updates") {
      if (what === "older") ui.older = !ui.older;
      else if (what === "updates") ui.updates = !ui.updates;
      else if (!ui.folds.delete(el.dataset.key)) ui.folds.add(el.dataset.key);
      paint();
      return;
    } else if (what === "stop") {
      ui.ask = el.dataset.sw;
      paint();
      pop.querySelector('[data-bell="ask-yes"]')?.focus?.();
      return;
    } else if (what === "ask-no") {
      const sw = ui.ask;
      ui.ask = null;
      paint();
      pop.querySelector(`[data-bell="stop"][data-sw="${sw}"]`)?.focus?.();
      return;
    } else if (what === "ask-yes") {
      const sw = el.dataset.sw;
      ui.ask = null;
      await post("/api/settings", { bell_kinds: { [sw]: false } });
      const kind = switchName(sw);
      window.denShell?.toastAction?.(
        tr("bell.undoMsg", { kind }),
        tr("bell.undo"),
        async () => {
          await post("/api/settings", { bell_kinds: { [sw]: true } });
          await refresh();
        },
        10000,
        { href: SETTINGS, label: tr("bell.settings") },
      );
      btn.focus();
    }
    await refresh();
  });
  if (typeof MutationObserver === "function")
    new MutationObserver(() => {
      if (bell.isOpen()) paint();
    }).observe(doc.documentElement, {
      attributes: true,
      attributeFilter: ["data-den-tz"],
    });
  window.addEventListener("den:project-colours-shown", () => {
    if (bell.isOpen()) paint();
  });
  void refresh();
  const timer = setInterval(() => {
    if (doc.visibilityState !== "hidden") void refresh();
  }, POLL_MS);
  window.addEventListener("focus", () => void refresh());
  window.addEventListener("pagehide", () => clearInterval(timer));
}
