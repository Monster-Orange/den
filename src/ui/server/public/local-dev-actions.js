import { denAction, showToast, undoToast } from "/page-kit/ui/action-den.js";

const t = (key, vars) => window.denShell?.t?.(key, vars) ?? key;

const SERVICES = "/api/workspaces/services";
const AUTOSTART = "/api/workspaces/services/autostart";

const setAutostart = (workspace, repo, autostart, headers) =>
  window.denShell.api(
    "POST",
    AUTOSTART,
    { workspace, repo, autostart },
    { headers },
  );

export async function removeServiceNow(workspace, address, button, redraw) {
  const slot = `service:${workspace}:${address}`;
  const out = await window.denShell.busyAction(
    "remove-service",
    (headers) =>
      window.denShell.api(
        "DELETE",
        SERVICES,
        { workspace, address },
        { headers },
      ),
    { button, slot, vars: { name: address }, toastFast: false },
  );
  await redraw();
  if (!out?.undo) return;
  undoToast({
    id: `remove-service:${workspace}:${address}`,
    text: t("busy.rmSvcS", { name: address }),
    anchor: button,
    slot,
    run: (headers) =>
      window.denShell.api(
        "POST",
        SERVICES,
        { workspace, restore: out.undo },
        { headers },
      ),
    after: redraw,
  });
}

export function sendAutostart({ ws, repo, autostart, button, done }) {
  return denAction({
    key: `autostart:${ws}:${repo}`,
    button,
    idempotent: true,
    failure: t("dlg.autoFail", { repo }),
    run: ({ id }) =>
      setAutostart(ws, repo, autostart, { "X-Den-Request-Id": id }),
    onDone: done,
  });
}

export function autostartOffToast({ ws, repo, dependents, after }) {
  undoToast({
    id: `autostart:${ws}:${repo}`,
    slot: `action:autostart:${ws}:${repo}`,
    text: t("dlg.autoOffDone", { repo }),
    lines: dependents.length
      ? [
          {
            text: t("dlg.autoOffDeps", { list: dependents.join(", ") }),
            data: { dependents: dependents.join(" ") },
          },
        ]
      : undefined,
    run: (headers) => setAutostart(ws, repo, true, headers),
    after,
  });
}

export function openFailedToast({ kind, cmd, msg, button }) {
  showToast({
    id: `open-${kind}`,
    kind: "error",
    anchor: button,
    text: t(kind === "editor" ? "dlg.editorFail" : "dlg.termFail", {
      cmd,
      msg,
    }),
    actions: [{ key: "copy", copy: cmd }],
  });
}
