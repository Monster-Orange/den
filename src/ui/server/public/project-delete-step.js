import { dialogHtml, holdOpen, mountDialog } from "/page-kit/ui/dialog-den.js";

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

const STYLE = `
.pd-r{border:1px solid var(--bad);border-radius:var(--radius-button);padding:10px 12px;font-size:var(--fs-s);line-height:1.5;display:grid;gap:8px}
.pd-r p,.pd-ok{margin:0}
.pd-r ul{margin:0;padding-left:18px}
.pd-o{display:flex;gap:8px;align-items:flex-start}
.pd-o>div{min-width:0;flex:1}
.pd-o input{width:18px;height:18px;margin:1.5px 0 0;flex:none;accent-color:var(--accent-fill)}
.pd-o label{display:block;font-weight:500;cursor:pointer}
.pd-ok{font-size:var(--fs-s);color:var(--ok)}
.pd-r .dk-err:empty{display:none}
@media (max-width:640px){
.pd-o input{width:22px;height:22px;margin:-0.5px 0 0;position:relative;z-index:1}
.pd-o label{position:relative}
.pd-o label::after{content:"";position:absolute;inset:-12px 0 -12px -32px}
}
`;

function ensureStyle() {
  if (document.getElementById("pd-style")) return;
  const s = document.createElement("style");
  s.id = "pd-style";
  s.textContent = STYLE;
  document.head.append(s);
}

const tr = (k, v) => window.denShell?.t?.(k, v) ?? k;
const SHOWN = 5;
const many = (k, n) => {
  const one = n === 1 ? tr(`${k}.one`, { n }) : k;
  return one === `${k}.one` || n !== 1 ? tr(k, { n }) : one;
};

const namesLine = (all) => {
  const rest = all.length - SHOWN;
  const names = all.slice(0, SHOWN).join(", ");
  return rest > 0 ? `${names}, ${tr("dlg.wMore", { n: rest })}` : names;
};

export function workLine(w, scope) {
  if (w.unreadable) return tr("dlg.wUnreadable");
  const never = (w.branches ?? []).filter((b) => !b.pushed);
  if (
    scope === "den" &&
    !w.files &&
    !w.stashes &&
    never.length &&
    never.length === (w.branches ?? []).length
  )
    return never
      .map((b) => {
        const vars = { branch: b.branch, n: b.commits };
        const one = b.commits === 1 ? tr("dlg.wNever.one", vars) : "";
        return one && one !== "dlg.wNever.one" ? one : tr("dlg.wNever", vars);
      })
      .join("; ");
  const parts = [];
  if (w.commits) parts.push(many("dlg.wCommits", w.commits));
  if (w.files) parts.push(many("dlg.wFiles", w.files));
  if (w.stashes) parts.push(many("dlg.wStashes", w.stashes));
  if (w.worktrees) parts.push(many("dlg.wTrees", w.worktrees));
  if (w.loose?.length)
    parts.push(tr("dlg.wLoose", { names: namesLine(w.loose) }));
  if (w.ignored?.length)
    parts.push(tr("dlg.wIgnored", { names: namesLine(w.ignored) }));
  return parts.join(", ");
}

function workHtml(work, scope, ids, fetchedAt) {
  if (!work.length && !fetchedAt)
    return `<p class="pd-ok" data-pd="clean">${esc(tr("dlg.wNoRepos"))}</p>`;
  if (!work.length)
    return `<p class="pd-ok" data-pd="clean">${esc(
      tr(scope === "directory" ? "dlg.wCleanDir" : "dlg.wCleanRepos", {
        age: fetchedAt ? ageWords(fetchedAt) : "",
      }),
    )}</p>`;
  const names = work.map((w) => w.repo).join(", ");
  return (
    `<div class="pd-r" data-pd="work"><p><b>${esc(tr("dlg.wHead"))}</b></p><ul>` +
    work
      .map((w) => `<li><b>${esc(w.repo)}</b>: ${esc(workLine(w, scope))}</li>`)
      .join("") +
    `</ul><div class="pd-o"><input type="checkbox" id="${ids.box}" class="cr" data-pd="tick" aria-describedby="${ids.err}">` +
    `<div><label for="${ids.box}">${esc(tr("dlg.wTick", { names }))}</label></div></div>` +
    `<p class="dk-err" id="${ids.err}" role="alert" data-pd="err"></p></div>`
  );
}

export function ageWords(ms, now = Date.now()) {
  const lang = window.denShell?.lang?.() || "en";
  const mins = Math.max(1, Math.round((now - ms) / 60_000));
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: "always" });
  if (mins < 60) return rtf.format(-mins, "minute");
  if (mins < 60 * 24) return rtf.format(-Math.round(mins / 60), "hour");
  return rtf.format(-Math.round(mins / 1440), "day");
}

const sig = (list, scope) =>
  JSON.stringify(list.map((w) => [w.repo, workLine(w, scope), w.key]));

export async function askKeepOrDelete({
  id,
  title,
  message,
  work = [],
  scope = "repos",
  fetchedAt = null,
  recheck,
  onDelete,
}) {
  ensureStyle();
  const ids = { box: `${id}-box`, err: `${id}-err` };
  const html = dialogHtml({
    kind: "confirm",
    id,
    ids: { h: `${id}-h`, m: `${id}-m` },
    title,
    body: `<p class="dk-text">${esc(message)}</p>`,
    extra: `<div data-pd="slot">${workHtml(work, scope, ids, fetchedAt)}</div>`,
    actions: [
      {
        label: tr("dlg.delete"),
        value: "ok",
        type: "button",
        className: "danger",
      },
      { label: tr("dlg.keep"), value: "cancel", kind: "primary" },
    ],
  });
  let deleted = false;
  let ticked = [];
  const handle = mountDialog(html, {
    focus: '[value="cancel"]',
    onClose: (value) => {
      deleted = value === "ok";
    },
  });
  const d = handle.dialog;
  const slot = d.querySelector('[data-pd="slot"]');
  const del = d.querySelector('button[value="ok"]');
  const box = () => d.querySelector('[data-pd="tick"]');
  const err = () => d.querySelector('[data-pd="err"]');
  const refuse = () => {
    const e = err();
    if (e) e.textContent = tr("dlg.wNeedTick");
    box()?.focus();
  };
  const finish = async () => {
    if (recheck) {
      const fresh = await recheck();
      if (fresh && sig(fresh, scope) !== sig(work, scope)) {
        work = fresh;
        if (work.length) {
          slot.innerHTML = workHtml(work, scope, ids, fetchedAt);
          refuse();
          throw new Error(tr("dlg.wNeedTick"));
        }
      }
    }
    ticked = work.map((w) => w.key);
    if (onDelete) await onDelete({ seen: ticked });
  };
  del.addEventListener("click", (e) => {
    e.preventDefault();
    if (work.length && !box()?.checked) return refuse();
    void holdOpen(d, finish, { button: del, value: "ok" });
  });
  await handle.closed;
  return { deleted, seen: deleted ? ticked : [] };
}
