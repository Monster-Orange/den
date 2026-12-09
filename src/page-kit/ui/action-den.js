import { runAction } from "/kit/action.js";
import { showToast } from "/kit/toast.js";
import { setUpBusy } from "/page-kit/ui/busy-den.js";

export { showToast };

export function denAction(spec) {
  setUpBusy();
  return runAction(spec);
}

export function undoToast({ id, text, anchor, lines, slot, run, after }) {
  if (!globalThis.document) return null;
  const here = () =>
    anchor?.isConnected && anchor.matches("button, input, select, textarea")
      ? anchor
      : undefined;
  const undo = () =>
    window.denShell
      .busyAction("undo", (headers) => run(headers), { button: here(), slot })
      .then((r) => {
        if (r !== undefined && r !== null) return after?.(r);
      });
  return showToast({
    id,
    text,
    lines,
    anchor: here(),
    actions: [{ key: "undo", run: () => void undo() }],
  });
}

export function redrawSettings(row) {
  document.querySelector("dialog.dn[open]")?.dispatchEvent(
    new CustomEvent("dn:action", {
      bubbles: true,
      detail: { action: `${row}|reload`, row },
    }),
  );
}
