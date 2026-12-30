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
export const fmtDate = (iso, style, zone) =>
  formatTime(iso, { style, zone }) || "";
export const when = (iso) => fmtDate(iso, "datetime");
export const turnOn = (button) =>
  sh().busyAction(
    "coach-turn-on",
    (headers) => sh().api("POST", "/api/coach/turn-on", {}, { headers }),
    { button },
  );
export const numbersHead = (r) =>
  r
    ? t("co.pg.numbers", {
        from: fmtDate(r.window.from, "date"),
        to: fmtDate(r.window.to, "date"),
        n: r.agents?.length ?? 0,
      })
    : "";
