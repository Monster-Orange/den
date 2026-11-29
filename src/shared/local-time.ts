
function parts(d: Date, zone?: string): Record<string, string> {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZoneName: "short",
  });
  const out: Record<string, string> = {};
  for (const p of f.formatToParts(d)) out[p.type] = p.value;
  return out;
}

function toDate(v: string | number | Date | undefined | null): Date | null {
  if (v === undefined || v === null || v === "") return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function localDateTime(
  v: string | number | Date | undefined | null,
  zone?: string,
): string {
  const d = toDate(v);
  if (!d) return v == null ? "" : String(v);
  const p = parts(d, zone);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute} ${p.timeZoneName}`;
}

export function localDate(
  v: string | number | Date | undefined | null,
  zone?: string,
): string {
  const d = toDate(v);
  if (!d) return v == null ? "" : String(v);
  const p = parts(d, zone);
  return `${p.year}-${p.month}-${p.day}`;
}
