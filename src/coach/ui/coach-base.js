import { formatTime } from "/kit/time.js";

export const sh = () => globalThis.window?.denShell;
export const t = (key, vars) => sh()?.t?.(key, vars) ?? key;
export const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
export const fmtDate = (iso, style) => formatTime(iso, { style }) || "";
export const when = (iso) => fmtDate(iso, "datetime");
