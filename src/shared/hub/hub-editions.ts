
export interface HubEditions {
  teamsHost?: string;
  enterpriseDomain?: string;
  talkUrl?: string;
  teamsNote?: string;
  enterpriseNote?: string;
}

function note(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const n = v.trim();
  if (!n || n.length > 200 || /[\r\n]/.test(n) || /\S@\S/.test(n))
    return undefined;
  return n;
}

const HOST =
  /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

function host(v: unknown): string | undefined {
  return typeof v === "string" && HOST.test(v.trim()) ? v.trim() : undefined;
}

function httpsUrl(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  try {
    const u = new URL(v.trim());
    return u.protocol === "https:" && !u.username && !u.password
      ? u.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

export function hubEditions(raw: unknown): HubEditions | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const out: HubEditions = {};
  const t = host(r.teams_host);
  if (t) out.teamsHost = t;
  const tn = t ? note(r.teams_note) : undefined;
  if (tn) out.teamsNote = tn;
  const d = host(r.enterprise_domain);
  if (d) out.enterpriseDomain = d;
  const dn = d ? note(r.enterprise_note) : undefined;
  if (dn) out.enterpriseNote = dn;
  const u = httpsUrl(r.talk_url);
  if (u) out.talkUrl = u;
  return Object.keys(out).length ? out : null;
}
