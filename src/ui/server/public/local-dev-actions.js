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
        `${SERVICES}/restore`,
        { workspace, restore: out.undo },
        { headers },
      ),
    after: redraw,
  });
}

export function sendAutostart(opts) {
  const { ws, repo, autostart, button, failure, done } = opts;
  return denAction({
    key: `autostart:${ws}:${repo}`,
    button,
    idempotent: true,
    failure,
    run: ({ id }) =>
      setAutostart(ws, repo, autostart, { "X-Den-Request-Id": id }),
    onDone: done,
  });
}

export function autostartOffToast(opts) {
  const { ws, repo, dependents, text, why, after } = opts;
  undoToast({
    id: `autostart:${ws}:${repo}`,
    slot: `action:autostart:${ws}:${repo}`,
    text,
    lines: dependents.length
      ? [
          {
            text: why,
            data: { dependents: dependents.join(" ") },
          },
        ]
      : undefined,
    run: (headers) => setAutostart(ws, repo, true, headers),
    after,
  });
}

export function openFailedToast({ kind, text, cmd, button }) {
  showToast({
    id: `open-${kind}`,
    kind: "error",
    anchor: button,
    text,
    actions: [{ key: "copy", copy: cmd }],
  });
}
