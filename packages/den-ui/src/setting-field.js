import { buttonHtml } from "./button.js";
import { settingLineHtml } from "./setting-row.js";
import { esc, kitT, safeId } from "./strings.js";

export const VERBS = ["save", "cancel", "delete", "close", "tryAgain"];

function words(lang, w) {
  if (w && typeof w === "object" && typeof w.key === "string")
    return kitT(lang, w.key, w.vars);
  return w == null ? "" : String(w);
}

function saveWords(lang, save) {
  if (save && typeof save === "object" && VERBS.includes(save.verb))
    return kitT(lang, "kit.verb." + save.verb);
  if (save == null || save === "") return kitT(lang, "kit.verb.save");
  return words(lang, save);
}

const asText = (v) =>
  Array.isArray(v) ? v.map(String).join("\n") : v == null ? "" : String(v);

export function fieldLines(v) {
  return asText(v)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

export function settingFieldHtml(o = {}) {
  const lang = o.lang;
  const id = safeId(o.id || "setfield");
  const name = o.name ? String(o.name) : id;
  const inId = id + "-in";
  const help = words(lang, o.help);
  const err = o.error ? words(lang, o.error) : "";
  const meta = settingLineHtml(o, id + "-meta");
  const described =
    (help ? id + "-help " : "") + (meta ? id + "-meta " : "") + id + "-err";
  const ph = o.placeholder
    ? ' placeholder="' + esc(words(lang, o.placeholder)) + '"'
    : "";
  const ro = !o.readOnly ? "" : o.who && !o.copy ? " disabled" : " readonly";
  const secret = o.type === "password" && !o.multiline;
  const value = secret ? "" : asText(o.value);
  const rows = Number.isInteger(o.rows) && o.rows > 0 ? o.rows : 4;
  const box = o.multiline
    ? '<textarea id="' +
      inId +
      '" name="' +
      esc(name) +
      '" rows="' +
      rows +
      '"' +
      ph +
      ' aria-describedby="' +
      described +
      '"' +
      ro +
      ">" +
      esc(value) +
      "</textarea>"
    : '<input type="' +
      (secret ? 'password" autocomplete="off' : "text") +
      '" id="' +
      inId +
      '" name="' +
      esc(name) +
      '" value="' +
      esc(value) +
      '"' +
      ph +
      ' aria-describedby="' +
      described +
      '"' +
      ro +
      ">";
  return (
    '<div class="den-setfield" id="' +
    id +
    '" data-den-setfield>' +
    '<label class="den-setfield-l" for="' +
    inId +
    '">' +
    esc(words(lang, o.label)) +
    "</label>" +
    box +
    (help
      ? '<p class="den-setfield-help" id="' +
        id +
        '-help">' +
        esc(help) +
        "</p>"
      : "") +
    '<p class="den-setfield-err" id="' +
    id +
    '-err" role="alert"' +
    (err ? "" : " hidden") +
    ">" +
    esc(err) +
    "</p>" +
    (o.readOnly
      ? meta + (o.copy
        ? '<div class="den-setfield-do">' +
          buttonHtml({ label: kitT(lang, "kit.verb.copy"), size: "sm", attrs: { "data-den-copy": "", "data-lang": lang } }).replace(' data-den-copy=""', " data-den-copy") +
          "</div>"
        : "")
      : '<div class="den-setfield-do">' +
        meta +
        buttonHtml({
          label: saveWords(lang, o.save),
          variant: "primary",
          size: "sm",
          disabled: true,
          attrs: { "data-den-setfield-save": "" },
        }) +
        "</div>") +
    "</div>"
  );
}

export function hydrateSettingField(el, opts = {}) {
  const lang = () =>
    typeof opts.lang === "function"
      ? opts.lang()
      : opts.lang ||
        (el.closest && el.closest("[lang]")
          ? el.closest("[lang]").getAttribute("lang")
          : undefined);
  const box = el.querySelector("textarea, input");
  const save = el.querySelector("[data-den-setfield-save]");
  const line = el.querySelector(".den-setfield-err");
  const busy =
    typeof opts.busy === "function"
      ? opts.busy
      : (button, go, o) =>
          import("./busy.js").then((m) => m.pending(button, go, o));
  let saved = box ? box.value : "";
  let saving = false;
  let turn = 0;
  let dead = false;

  function error(text) {
    if (!line || dead) return;
    line.textContent = text || "";
    line.hidden = !text;
  }
  function follow() {
    if (!save || dead) return;
    save.disabled =
      saving || !box || box.readOnly || box.disabled || box.value === saved;
  }

  async function run(e) {
    if (e && e.preventDefault) e.preventDefault();
    if (saving || dead || !opts.onSave || !box || box.value === saved) return;
    saving = true;
    const mine = ++turn;
    error("");
    const typed = box.value;
    let ok = false;
    try {
      await busy(
        save,
        async () => {
          const r = await opts.onSave(typed, fieldLines(typed));
          if (!dead) {
            const untouched = box.value === typed;
            saved =
              box.type === "password" ? "" : typeof r === "string" ? r : typed;
            if (untouched) box.value = saved;
          }
          ok = true;
          return r;
        },
        {
          onFail: () => {
            saving = false;
            follow();
          },
        },
      );
    } catch {
      ok = false;
    }
    if (mine !== turn) return;
    saving = false;
    if (dead) return;
    if (!ok) error(kitT(lang(), "kit.setrow.error"));
    follow();
  }

  const onInput = () => {
    error("");
    follow();
  };
  const onClick = (e) => run(e);
  const onKey = (e) => {
    if (e && e.key === "Enter" && box && box.tagName === "INPUT") run(e);
  };
  if (box) {
    box.addEventListener("input", onInput);
    box.addEventListener("keydown", onKey);
  }
  if (save) save.addEventListener("click", onClick);
  follow();

  return {
    value: () => (box ? box.value : ""),
    save: () => run(null),
    error,
    destroy() {
      dead = true;
      if (box) {
        box.removeEventListener("input", onInput);
        box.removeEventListener("keydown", onKey);
      }
      if (save) save.removeEventListener("click", onClick);
    },
  };
}

export function mountSettingField(el, opts = {}) {
  el.innerHTML = settingFieldHtml(opts);
  return hydrateSettingField(el.firstElementChild, opts);
}
