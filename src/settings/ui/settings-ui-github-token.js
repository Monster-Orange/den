import { L } from "./settings-common.js";
import { escR } from "./settings-ui-runtimes.js";

const URL_PATH = "/api/secrets/github-token";

const stateText = (v) =>
  v?.set ? L("set.ui.isSet", "set") : L("set.ui.notSet", "not set");

const words = () => ({
  field: L("gh.field", "Token (ghp_… or github_pat_…)"),
  save: L("set.ui.save", "Save"),
  remove: L("set.ui.boxRemove", "Remove"),
  removeTitle: L("gh.removeTitle", "Remove the GitHub token?"),
  removeBody: L(
    "gh.removeBody",
    "Agents started from now on work as your own GitHub account again.", // words-ok: GitHub's own word
  ),
  failed: L("set.ui.notSaved", "Not saved"),
});

async function send(ctx, method, body, button) {
  const r = await ctx.shell.busyAction(
    "save",
    (headers) => ctx.shell.api(method, URL_PATH, body, { headers }),
    { button },
  );
  if (r?.ok) ctx.data.github_token = r.github_token;
  return r;
}

export function drawGithubToken(host, ctx) {
  const w = words();
  const view = ctx.data.github_token;
  host.innerHTML =
    `<div style="display:grid;gap:6px"><output class="set-ro" data-gh-state="${view?.set ? "set" : "unset"}">${escR(stateText(view))}</output>` +
    `<label class="set-note" style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">${escR(w.field)} <input type="password" autocomplete="off" spellcheck="false" data-gh-input aria-label="${escR(w.field)}"> <button type="button" class="den-btn sm" data-gh-save>${escR(w.save)}</button> <button type="button" class="den-btn sm" data-gh-remove${view?.saved ? "" : " hidden"}>${escR(w.remove)}</button></label>` +
    `<p class="set-note" data-gh-note hidden></p></div>`;
  const input = host.querySelector("[data-gh-input]");
  const note = host.querySelector("[data-gh-note]");
  const run = async (method, body, button) => {
    note.hidden = true;
    try {
      const r = await send(ctx, method, body, button);
      if (r?.ok) return drawGithubToken(host, ctx);
      if (r === undefined) return;
    } catch {
      /* the note below says so */
    }
    note.textContent = w.failed;
    note.hidden = false;
  };
  host.querySelector("[data-gh-save]").addEventListener("click", (e) => {
    const token = input.value;
    input.value = "";
    if (!token.trim()) return input.focus();
    void run("POST", { token }, e.currentTarget);
  });
  host
    .querySelector("[data-gh-remove]")
    .addEventListener("click", async (e) => {
      const button = e.currentTarget;
      const { askConfirm } = await import("/page-kit/ui/dialog-den.js");
      const ok = await askConfirm({
        title: w.removeTitle,
        message: w.removeBody,
        okLabel: w.remove,
        danger: true,
      });
      if (ok) void run("DELETE", undefined, button);
    });
}

drawGithubToken.shell = (ctx, row) => {
  const w = words();
  const view = ctx.data?.github_token;
  return {
    kind: "form",
    id: `${row.id}.form`,
    label: row.label,
    help: `${row.description} (${stateText(view)})`,
    action: "",
    attrs: {
      "data-den-act": `${row.id}|token`,
      "data-gh-state": view?.set ? "set" : "unset",
    },
    rows: [
      {
        kind: "text",
        id: `${row.id}.form.token`,
        name: "token",
        type: "password",
        mono: true,
        label: w.field,
        value: "",
        required: true,
      },
    ],
    submit: w.save,
    ...(view?.saved
      ? {
          aside: {
            label: w.remove,
            action: `${row.id}|remove`,
            danger: true,
            confirm: {
              title: w.removeTitle,
              body: w.removeBody,
              okLabel: w.remove,
              danger: true,
            },
          },
        }
      : {}),
  };
};

drawGithubToken.act = async (action, ctx, el) => {
  const verb = String(action).split("|")[1];
  if (verb === "reload") return true;
  const button =
    el?.tagName === "FORM"
      ? (el.querySelector('button[type="submit"]') ?? undefined)
      : el;
  let r;
  if (verb === "remove") r = await send(ctx, "DELETE", undefined, button);
  else if (verb === "token") {
    const form = el?.tagName === "FORM" ? el : el?.closest?.("form");
    const token = String(form?.querySelector?.('[name="token"]')?.value ?? "");
    if (!token.trim()) return false;
    r = await send(ctx, "POST", { token }, button);
  } else return false;
  if (r === undefined) return false;
  if (!r.ok) throw new Error(words().failed);
  return true;
};
