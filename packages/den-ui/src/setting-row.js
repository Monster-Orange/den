import { buttonHtml } from "./button.js";
import { SAVING_AFTER_MS } from "./savestate.js";
import { esc, kitT, safeId } from "./strings.js";
import { formatTitle, timeHtml, upgradeTimes } from "./time.js";

const STATES = ["idle", "saving", "saved", "error"];

function joinWho(lang, who) {
  try {
    return new Intl.ListFormat(lang || "en", {
      style: "long",
      type: "conjunction",
    }).format(who);
  } catch {
    return who.join(", ");
  }
}

function sentenceHtml(lang, key, vars, time) {
  const mark = "\u0000t\u0000";
  return esc(kitT(lang, key, { ...vars, time: mark })).replace(
    mark,
    () => time,
  );
}

export function settingStateText(state, lang) {
  return state === "saving"
    ? kitT(lang, "kit.savestate.saving")
    : state === "saved"
      ? kitT(lang, "kit.savestate.saved")
      : state === "error"
        ? kitT(lang, "kit.setrow.error")
        : "";
}

function canHtml(who, lang) {
  const names = who.filter((w) => w != null && w !== "").map(String);
  return names.length
    ? esc(kitT(lang, "kit.setrow.who", { who: joinWho(lang, names) }))
    : esc(kitT(lang, "kit.setrow.nobody"));
}

function changedHtml({ last, lang, now, zone }) {
  const t =
    last && last.at
      ? timeHtml(last.at, { style: "relative", locale: lang, now, zone })
      : "";
  if (!t) return esc(kitT(lang, "kit.setrow.never"));
  if (!last.you)
    return sentenceHtml(lang, "kit.setrow.last", { who: last.by ?? "" }, t);
  const age = Math.abs(
    (now ? new Date(now) : new Date()).getTime() - new Date(last.at).getTime(),
  );
  return age < 45_000
    ? `<time datetime="${esc(new Date(last.at).toISOString())}" title="${esc(formatTitle(last.at, { locale: lang, now, zone }))}">${esc(kitT(lang, "kit.setrow.lastyounow"))}</time>`
    : sentenceHtml(lang, "kit.setrow.lastyou", {}, t);
}

export function settingMetaHtml(o = {}) {
  const parts = [];
  if (o.readOnly && o.who) parts.push(canHtml(o.who, o.lang));
  if (o.last !== undefined) parts.push(changedHtml(o));
  return parts.join(" · ");
}

export function settingLineHtml(o, id, tag = "p") {
  const words = settingMetaHtml(o);
  return words
    ? `<${tag} class="den-setrow-meta" id="${esc(id)}">${words}</${tag}>`
    : "";
}

export function settingRowHtml(o = {}) {
  const id = safeId(o.id || "den-setrow");
  const lang = o.lang;
  const state = STATES.includes(o.state) ? o.state : "idle";
  const f = o.form && o.form.action ? o.form : null;
  const tag = f ? "form" : "div";
  const help = o.help ? String(o.help) : "";
  const meta = settingLineHtml(o, id + "-meta");
  const describedBy = [help && id + "-help", meta && id + "-meta"]
    .filter(Boolean)
    .join(" ");
  return (
    "<" +
    tag +
    ' class="den-setrow" id="' +
    id +
    '" data-den-setrow' +
    (f
      ? ' method="' +
        esc(f.method || "post") +
        '" action="' +
        esc(f.action) +
        '">' +
        (f.csrf != null
          ? '<input type="hidden" name="' +
            esc(f.field || "csrf") +
            '" value="' +
            esc(f.csrf) +
            '">'
          : "")
      : ">") +
    '<label class="den-setrow-l"><input type="checkbox" role="switch" class="den-switch-input" id="' +
    id +
    '-cb" name="' +
    esc(o.name || id) +
    '" value="on"' +
    (describedBy ? ' aria-describedby="' + describedBy + '"' : "") +
    (o.checked ? " checked" : "") +
    (o.readOnly ? " disabled" : "") +
    "> <span>" +
    esc(o.label) +
    "</span></label>" +
    (help
      ? '<p class="den-setrow-help" id="' + id + '-help">' + esc(help) + "</p>"
      : "") +
    meta +
    (o.readOnly
      ? ""
      : '<div class="den-setrow-act">' +
        buttonHtml({
          label: kitT(lang, "kit.setrow.save"),
          type: f ? "submit" : "button",
          attrs: { "data-den-setrow-save": "" },
        }).replace(' data-den-setrow-save=""', " data-den-setrow-save") +
        '<p class="den-savestate den-setrow-state" id="' +
        id +
        '-state" data-state="' +
        state +
        '" role="status">' +
        esc(settingStateText(state, lang)) +
        "</p></div>") +
    "</" +
    tag +
    ">"
  );
}

export function hydrateSettingRow(el, opts = {}) {
  const lang = () =>
    typeof opts.lang === "function"
      ? opts.lang()
      : opts.lang ||
        (el.closest && el.closest("[lang]")
          ? el.closest("[lang]").getAttribute("lang")
          : undefined);
  const box = el.querySelector('input[type="checkbox"]');
  const save = el.querySelector("[data-den-setrow-save]");
  const line = el.querySelector(".den-setrow-state");
  let busy = false;
  let slow = 0;
  let dead = false;

  function set(state) {
    if (!line || dead) return;
    const s = STATES.includes(state) ? state : "idle";
    line.setAttribute("data-state", s);
    line.textContent = settingStateText(s, lang());
  }

  function run(e) {
    if (e) e.preventDefault();
    if (busy || dead || !opts.onSave || (box && box.disabled)) return;
    busy = true;
    save.setAttribute("aria-disabled", "true");
    clearTimeout(slow);
    slow = setTimeout(() => busy && set("saving"), SAVING_AFTER_MS);
    let p;
    try {
      p = Promise.resolve(opts.onSave(box ? box.checked : false));
    } catch (err) {
      p = Promise.reject(err);
    }
    return p.then(
      () => done("saved"),
      () => done("error"),
    );
  }

  function done(state) {
    clearTimeout(slow);
    busy = false;
    if (dead) return;
    save.removeAttribute("aria-disabled");
    set(state);
  }

  const onChange = () => {
    if (!busy) set("idle");
  };
  const onClick = (e) => {
    if (!opts.onSave) return;
    run(e);
  };
  const onSubmit = (e) => {
    if (opts.onSave) run(e);
  };
  if (box) box.addEventListener("change", onChange);
  if (save) save.addEventListener("click", onClick);
  if (el.tagName === "FORM") el.addEventListener("submit", onSubmit);
  upgradeTimes(el);

  return {
    set,
    checked: () => !!(box && box.checked),
    save: () => run(null),
    destroy() {
      dead = true;
      clearTimeout(slow);
      if (box) box.removeEventListener("change", onChange);
      if (save) save.removeEventListener("click", onClick);
      if (el.tagName === "FORM") el.removeEventListener("submit", onSubmit);
    },
  };
}

export function mountSettingRow(el, opts = {}) {
  el.innerHTML = settingRowHtml(opts);
  return hydrateSettingRow(el.firstElementChild, opts);
}
