import { dialogHtml, mountDialog } from "/page-kit/ui/dialog-den.js";

let asked = false;

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

const answer = (body) =>
  // busy-ok: sent after its dialog or notice closed; the page reloads on success
  window.denShell.api("POST", "/api/workspaces", {
    name: "default", // words-ok: the old project's key
    action: "legacy-default",
    ...body,
  });

function sayRemoved() {
  const sh = window.denShell;
  answer({ answer: "seen" }).catch(sh.errorToast);
  sh.toastAction(
    sh.t("pj.legacyRemoved"),
    sh.t("toast.undo"),
    () =>
      answer({ answer: "undo" })
        .then(() => location.reload())
        .catch(sh.errorToast),
    15000,
  );
}

async function askRename(suggested) {
  const sh = window.denShell;
  const t = (key) => esc(sh.t(key));
  let typed = null;
  await mountDialog(
    dialogHtml({
      kind: "confirm",
      id: "ld-dlg",
      ids: { h: "ld-h", m: "ld-m" },
      title: sh.t("dlg.legacyT"),
      body: `<p class="dk-text">${t("dlg.legacy")}</p>`,
      extra: `<style>#ld-name { flex: 1; min-width: 0; padding: 6px 8px; border: 1px solid var(--border-strong); border-radius: 6px; background: var(--bg); color: var(--text); font: inherit; }</style><label class="dk-opt"><span>${t("dlg.legacyName")}</span> <input id="ld-name" value="${esc(suggested)}" autocomplete="off"></label>`,
      actions: [
        { label: sh.t("dlg.legacyKeep"), value: "cancel" },
        { label: sh.t("pj.rename"), value: "ok", kind: "primary" },
      ],
    }),
    {
      onClose: (value, d) => {
        if (value === "ok") typed = d.querySelector("#ld-name").value;
      },
    },
  ).closed;
  try {
    if (typed === null) return await answer({ answer: "keep" });
    await answer({ answer: "rename", to: typed });
    location.reload();
  } catch (err) {
    sh.errorToast(err);
  }
}

export function offerLegacyDefault(data) {
  if (asked || !data?.legacyDefault) return;
  asked = true;
  if (data.legacyDefault === "removed") sayRemoved();
  else void askRename(data.suggestedName);
}
