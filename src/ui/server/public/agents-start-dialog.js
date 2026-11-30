import { formatTime } from "/kit/time.js";

function agoPlain(iso) {
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  return formatTime(iso, { style: ms < 48 * 3600_000 ? "relative" : "date" });
}

export { agoPlain };
