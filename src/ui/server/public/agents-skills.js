import { api, esc, st, t } from "/agents-core.js";

const HELD = {
  code: "ag.new.skillHeldCode",
  uncovered: "ag.new.skillHeldUncovered",
  own_plugin: "ag.new.skillHeldOwn",
  unreadable: "ag.new.skillHeldBad",
};

const state = { asked: "", data: null, off: new Set() };

const host = () => {
  const dlg = st.root.querySelector("#ag-skills");
  if (dlg) return dlg;
  const at = st.root.querySelector("#ag-r-ready");
  if (!at) return null;
  const el = document.createElement("div");
  el.className = "fld skl";
  el.id = "ag-skills";
  el.hidden = true;
  at.after(el);
  if (!document.querySelector("link[href='/agents-skills.css']")) {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "/agents-skills.css";
    document.head.append(css);
  }
  el.addEventListener("change", (e) => {
    const id = e.target?.dataset?.skill;
    if (!id) return;
    if (e.target.checked) state.off.delete(id);
    else state.off.add(id);
    paint();
  });
  return el;
};

const source = (from) =>
  from
    .map((f) =>
      f.kind === "company" || f.kind === "person"
        ? t(`ag.new.skillFrom.${f.kind}`)
        : t(`ag.new.skillFrom.${f.kind}`, { name: f.name }),
    )
    .join(", ");

const cost = (skills) =>
  Math.ceil(
    skills.reduce((n, s) => n + (s.id.length + s.description.length) / 4, 0),
  );

function rowHtml(s) {
  const off = state.off.has(s.id);
  return (
    `<label class="skr${s.held ? " held" : ""}"><input type="checkbox" data-skill="${esc(s.id)}"` +
    `${s.held ? " disabled" : ""}${s.held || off ? "" : " checked"}>` +
    `<span class="skn">${esc(s.id)}</span>` +
    `<span class="skd">${esc(s.description)}</span>` +
    `<span class="sks">${esc(source(s.from))}</span>` +
    (s.held
      ? `<span class="tagx warn skw">${esc(t(HELD[s.held], { file: s.file }))}</span>`
      : "") +
    (s.url
      ? `<a class="lnk skw" href="${esc(s.url)}" target="_blank" rel="noopener">${esc(t("ag.new.skillHeldLink"))}</a>`
      : "") +
    "</label>"
  );
}

function paint() {
  const el = host();
  const d = state.data;
  if (!el) return;
  el.hidden = !d || !d.on;
  if (el.hidden) return;
  const live = d.skills.filter((s) => !s.held && !state.off.has(s.id));
  const body = !d.runtimeGets
    ? `<p class="helpl" data-skills-runtime>${esc(t("ag.new.skillsRuntime", { runtime: state.runtime }))}</p>`
    : d.skills.length
      ? `<p class="helpl">${esc(t("ag.new.skillsOn", { n: live.length }))}</p>` +
        `<div class="skl-rows">${d.skills.map(rowHtml).join("")}</div>` +
        `<p class="helpl">${esc(t("ag.new.skillsTokens", { n: cost(live) }))}</p>`
      : `<p class="helpl">${esc(t("ag.new.skillsNone"))}</p>`;
  el.innerHTML =
    `<span class="k">${esc(t("ag.new.skills"))}</span>` +
    body +
    `<p class="helpl" data-skills-note>${esc(t("ag.new.skillsNote"))}</p>`;
}

export function resetSkills(off = []) {
  state.asked = "";
  state.data = null;
  state.off = new Set(off);
  const el = st.root?.querySelector("#ag-skills");
  if (el) el.hidden = true;
}

export async function refreshSkills(workspace, persona, runtime, label) {
  if (!workspace || !persona) return;
  const key = `${workspace}\n${persona}\n${runtime}`;
  if (key === state.asked) return;
  state.asked = key;
  state.runtime = label || runtime;
  try {
    const got = await api(
      "GET",
      `/api/hub/skills/offered?workspace=${encodeURIComponent(workspace)}&persona=${encodeURIComponent(persona)}&runtime=${encodeURIComponent(runtime ?? "")}`,
    );
    if (state.asked !== key) return;
    state.data = got;
  } catch {
    if (state.asked !== key) return;
    state.asked = "";
    state.data = null;
  }
  paint();
}

export const skillsOff = () => {
  const d = state.data;
  if (!d?.on || !d.runtimeGets) return [];
  const ids = new Set(d.skills.map((s) => s.id));
  return [...state.off].filter((id) => ids.has(id));
};

export const skillsPicked = () => {
  const d = state.data;
  if (!d?.on || !d.runtimeGets) return undefined;
  return [...state.off];
};

export const skillsDiffer = (was = []) => {
  const now = skillsPicked();
  if (now === undefined) return false;
  return now.length !== was.length || now.some((id) => !was.includes(id));
};
