import { configureDialog, dialogFrame, dialogHtml, mountDialog, mountPop } from "./dialog.js";
import { configureReport, openReport } from "./report.js";
import { mountSettingsShell } from "./settings-shell.js";
import { setProduct } from "./strings.js";

setProduct("Den");

configureReport({
  library: "/vendor/html-to-image.js",
  adapter: {
    info: () => ({ repos: [{ repo: "example/app", visibility: "private" }], captureSeconds: 30 }),
    send: async () => ({ status: 200, data: { url: location.href, number: 1, filed: true } }),
  },
});
configureDialog({
  report: () => '<button type="button" class="den-btn" data-gal-report>Report an issue</button>',
});
document.addEventListener("click", (e) => {
  const b = e.target instanceof Element ? e.target.closest("[data-gal-report]") : null;
  if (b) void openReport({ opener: b });
});

function frame(spec, onAction) {
  const h = mountDialog(dialogFrame(spec), { remove: true, onAction });
  h.show(document.activeElement);
  return h;
}

const long = Array.from({ length: 30 }, (_, i) => `<p>Line ${i + 1}. The body scrolls; the header and the footer stay where they are.</p>`).join("");

let shell = null;
const settingsSpec = {
  kind: "settings",
  title: "Settings",
  base: location.pathname,
  closeHref: location.pathname,
  current: "general",
  link: { label: "Account", href: "#account", open: false },
  panes: [
    { id: "general", title: "General", rows: [
      { kind: "form", id: "g-one", label: "A form with one field", action: "#", submit: "Save name", rows: [{ kind: "text", id: "g-pname", label: "Project name", help: "Its buttons sit level with the field, at the end.", value: "default", maxLength: 60 }] },
      { kind: "form", id: "g-two", label: "A form with two fields", action: "#", submit: "Save", rows: [{ kind: "text", id: "g-first", label: "First name", value: "" }, { kind: "text", id: "g-last", label: "Last name", value: "" }] },
      { kind: "toggle", id: "g-sounds", label: "Sounds", instant: true, checked: true },
    ] },
    { id: "theme", title: "Theme", rows: [
      { kind: "picker", id: "t-mode", label: "Theme", value: "auto", options: [
        { value: "auto", label: "Match the system" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" },
      ] },
    ] },
    { id: "about", title: "About", rows: [{ kind: "note", id: "a-ver", html: "<p>Version 0.24.0</p>" }] },
  ],
};

let pop = null;
function anchored() {
  pop ??= mountPop(dialogHtml({
    id: "gal-flt",
    anchored: true,
    title: "Filter",
    body: '<form id="gal-flt-f"><label class="gal-c"><input type="checkbox" name="s" value="open" data-pop-focus> Open</label><label class="gal-c"><input type="checkbox" name="s" value="done"> Done</label></form>',
    actions: [{ label: "Apply", value: "apply", kind: "primary", attrs: { form: "gal-flt-f" } }, { label: "Cancel", value: "cancel" }],
  }), {
    onAction: () => {
      window.filtered = new FormData(document.getElementById("gal-flt-f")).getAll("s");
    },
  });
  document.getElementById("gal-flt-f").addEventListener("submit", (e) => e.preventDefault());
  pop.show(document.querySelector('[data-gal="anchored"]'));
}

const CASES = [
  ["confirm", "A short confirm", () => frame({
    title: "Delete this project?",
    size: "sm",
    role: "alertdialog",
    body: "<p>Its agents stop and its history is removed. This can't be undone.</p>",
    actions: [{ label: "Delete", value: "ok", kind: "danger" }, { label: "Cancel", value: "cancel" }],
  })],
  ["form", "A form", () => frame({
    title: "New project",
    size: "md",
    form: { id: "gal-np" },
    body: '<label class="gal-f">Name<input name="name" required></label><label class="gal-f">Short name<input name="short" maxlength="12"></label>',
    actions: [{ label: "Create", value: "ok", kind: "primary" }, { label: "Cancel", value: "cancel" }],
  }, async (value, d) => {
    window.created = Object.fromEntries(new FormData(d.querySelector("form#gal-np")));
    d.close(value);
  })],
  ["report", "Report an issue (3 steps)", () => void openReport({ opener: document.activeElement })],
  ["long", "A long body, footer pinned", () => frame({
    title: "What's new",
    body: `<div class="gal-long">${long}</div>`,
    actions: [{ label: "Got it", value: "ok", kind: "primary" }],
  })],
  ["settings", "Settings, with a sidebar", () => {
    shell ??= mountSettingsShell({ kind: "settings", src: async () => settingsSpec });
    shell.open("general");
  }],
  ["details", "A details card", () => frame({
    title: "Agent: App Kit",
    size: "md",
    body: '<dl class="gal-dl"><dt>Project</dt><dd>den</dd><dt>Persona</dt><dd>Back-end developer</dd><dt>Started</dt><dd>Today, 09:55</dd><dt>Branch</dt><dd>kit/settings-shell</dd></dl>',
    actions: [{ label: "View more", value: "more", kind: "primary" }, { label: "Close", value: "cancel" }],
  })],
  ["busy", "Busy, please wait", () => {
    const h = frame({
      title: "Restarting Den",
    size: "sm",
      body: '<div class="gal-wait" role="status"><span class="gal-spin" aria-hidden="true"></span><span>Please wait. This takes about 10 seconds.</span></div>',
      actions: [{ label: "Run in the background", value: "cancel" }],
    });
    setTimeout(() => h.close("done"), 10_000);
  }],
  ["anchored", "Anchored pop-up (a filter)", anchored],
];

const list = document.getElementById("gal-list");
for (const [id, label] of CASES)
  list.insertAdjacentHTML("beforeend", `<li><button type="button" class="den-btn" data-gal="${id}">${label}</button></li>`);

const phone = document.getElementById("gal-phone");
const at390 = document.getElementById("gal-390");
list.addEventListener("click", (e) => {
  const b = e.target instanceof Element ? e.target.closest("[data-gal]") : null;
  if (!b) return;
  if (at390.checked) {
    document.getElementById("gal-frame").src = `${location.pathname}?open=${b.dataset.gal}`;
    phone.hidden = false;
    return;
  }
  CASES.find((c) => c[0] === b.dataset.gal)?.[2]();
});
document.getElementById("gal-phone-x").addEventListener("click", () => {
  phone.hidden = true;
  document.getElementById("gal-frame").src = "about:blank";
});
const want = new URL(location.href).searchParams.get("open");
if (want) CASES.find((c) => c[0] === want)?.[2]();
