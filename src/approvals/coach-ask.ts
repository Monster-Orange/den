export interface CoachAsk {
  finding: string;
  kind: string;
  persona: string;
  vars: Readonly<Record<string, string | number>>;
}

export function coachAskOf(raw: unknown): CoachAsk | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === "string" ? v.slice(0, 128) : "");
  if (!/^[a-z_]{1,32}$/.test(s(r.kind)) || !s(r.persona) || !s(r.finding))
    return undefined;
  const vars: Record<string, string | number> = {};
  const rv = r.vars;
  if (rv && typeof rv === "object" && !Array.isArray(rv))
    for (const [k, v] of Object.entries(rv as Record<string, unknown>).slice(
      0,
      8,
    )) {
      if (!/^[a-z][a-zA-Z0-9_]{0,31}$/.test(k)) continue;
      if (typeof v === "number" && Number.isFinite(v)) vars[k] = v;
      else if (typeof v === "string") vars[k] = v.slice(0, 128);
    }
  return Object.freeze({
    finding: s(r.finding),
    kind: s(r.kind),
    persona: s(r.persona),
    vars: Object.freeze(vars),
  });
}
