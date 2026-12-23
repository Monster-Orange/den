import { showToast } from "/kit/toast.js";
import { esc } from "./persona-ui.js";
import { dialogWord } from "/kit/dialog.js";
import { dialogHtml, mountDialog } from "/page-kit/ui/dialog-den.js";

const PLAN_URL = "/api/hub/personas/copy-all";
const DONE = ["copied", "renamed"];

const t = (key, vars) => window.denShell?.t?.(key, vars) ?? key;
const api = (method, url, body, o) => window.denShell.api(method, url, body, o);
const busy = (run, button) =>
  window.denShell.busyAction("save", run, { button, skipDone: () => true });

const say = (kind, text, extra) =>
  showToast({ id: "persona-copy:all", kind, text, ...extra });

const nameOf = (ctx, id) => {
  const p = ctx.personas.find((x) => x.id === id);
  return p?.displayName || id;
};

const writes = (items) => items.filter((i) => i.action !== "skip_match");

const doneText = (n) =>
  n === 1
    ? t("pe.copyAll.done.one")
    : t("pe.copyAll.done.n", { count: String(n) });

function ask(spec) {
  const h = mountDialog(
    dialogHtml({
      id: "pe-copyall",
      kind: "confirm",
      title: spec.title,
      body: spec.body,
      attrs: { "data-cpa": spec.state },
      actions: [
        { label: spec.no, value: "cancel" },
        { label: spec.yes, value: spec.value, kind: "primary" },
      ],
    }),
    { focus: `[value="${spec.value}"]` },
  );
  return h.closed.then((v) => v === spec.value);
}

const list = (rows) => `<ul class="pe-copylist">${rows.join("")}</ul>`;

function confirmList(ctx, plan) {
  const rows = plan.items.map(
    (i) =>
      `<li data-cpa-id="${esc(i.id)}" data-cpa-action="${i.action}">` +
      `${esc(t(`ap.det.persona_copy_all.${i.action}`, { name: nameOf(ctx, i.id), to: i.name }))}</li>`,
  );
  return ask({
    state: "list",
    title: t("pe.copyAll"),
    body:
      list(rows) +
      `<p class="dk-text">${esc(t("ap.det.persona_copy_all.hub", { hub: plan.hub }))} ` +
      `${esc(t("ap.det.persona_copy_all.then"))}</p>`,
    no: dialogWord("cancel"),
    yes: t("pe.copyAll.ok", { count: String(writes(plan.items).length) }),
    value: "ok",
  });
}

const whyText = (ctx, code) =>
  ["hub_unreachable", "persona_changed", "persona_gone"].includes(code)
    ? t(`pe.copyAll.why.${code}`)
    : t(ctx.why(code), { field: "" });

const link = (url, label) =>
  url
    ? ` <a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`
    : "";

async function partFailure(ctx, sent, outcomes) {
  const pane = await api("GET", "/api/hub/personas").catch(() => null);
  const rows = outcomes.map((o) => {
    const name = nameOf(ctx, o.id);
    const ok = DONE.includes(o.outcome);
    const slug = sent.find((i) => i.id === o.id)?.slug;
    const url = pane?.hub?.personas?.[`hub.${slug}`]?.url ?? ctx.listUrl;
    return (
      `<li data-cpa-id="${esc(o.id)}" data-cpa-outcome="${o.outcome}">` +
      (ok
        ? esc(t("pe.copyAll.copied", { name })) +
          link(url, t("pe.copyAll.seeOne"))
        : `<span class="pe-copyfail">${esc(t("pe.copyAll.failed", { name, why: whyText(ctx, o.outcome) }))}</span>`) +
      `</li>`
    );
  });
  const done = outcomes.filter((o) => DONE.includes(o.outcome)).length;
  return ask({
    state: "result",
    title: t("pe.copyAll.partTitle", {
      done: String(done),
      total: String(outcomes.length),
    }),
    body: list(rows),
    no: dialogWord("close"),
    yes: t("pe.hub.tryAgain"),
    value: "retry",
  });
}

async function call(ctx, request) {
  let out = null;
  const button = ctx.anchor;
  if (button) button.disabled = true;
  try {
    await busy(async (headers) => {
      try {
        out = await request(headers);
      } catch (e) {
        say("error", t(ctx.why(e?.data?.code ?? e?.code), { field: "" }));
      }
    }, button);
  } finally {
    if (button) button.disabled = false;
  }
  return out;
}

const readPlan = (ctx) => call(ctx, () => api("GET", PLAN_URL));

async function send(ctx, items) {
  const r = await call(ctx, (headers) =>
    api("POST", `${PLAN_URL}/run`, { plan: items }, { headers }),
  );
  if (!r) return;
  const outcomes = r.outcomes.filter((o) => o.outcome !== "skipped");
  const done = outcomes.filter((o) => DONE.includes(o.outcome)).length;
  if (done) ctx.done();
  if (done === outcomes.length) {
    const actions = ctx.listUrl
      ? [
          {
            key: "persona-see",
            label: t(done === 1 ? "pe.copyAll.seeOne" : "pe.copyAll.see"),
            run: () => window.open(ctx.listUrl, "_blank", "noopener"),
          },
        ]
      : [];
    return say("ok", done ? doneText(done) : t("pe.copyAll.nothing"), {
      actions,
    });
  }
  if (await partFailure(ctx, items, outcomes)) {
    const failed = outcomes
      .filter((o) => !DONE.includes(o.outcome))
      .map((o) => o.id);
    await retry(ctx, items, failed);
  }
}

async function retry(ctx, seen, ids) {
  const plan = await readPlan(ctx);
  if (!plan) return;
  const items = plan.items.filter((i) => ids.includes(i.id));
  if (!writes(items).length) return say("ok", t("pe.copyAll.nothing"));
  const changed = items.some((i) => {
    const was = seen.find((s) => s.id === i.id);
    return was.hash !== i.hash || was.name !== i.name;
  });
  if (changed && !(await confirmList(ctx, { ...plan, items }))) return;
  await send(ctx, items);
}

let running = false;

export async function copyAll(ctx) {
  if (running) return;
  running = true;
  try {
    await run(ctx);
  } finally {
    running = false;
  }
}

async function run(ctx) {
  const plan = await readPlan(ctx);
  if (!plan) return;
  if (!writes(plan.items).length) return say("ok", t("pe.copyAll.nothing"));
  if (await confirmList(ctx, plan)) await send(ctx, plan.items);
}
