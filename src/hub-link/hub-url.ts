export function hubUrlProblem(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return `hub.url is not a URL: ${url}`;
  }
  const local =
    ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname) ||
    u.hostname.endsWith(".localhost");
  if (u.protocol !== "https:" && !(u.protocol === "http:" && local))
    return `hub.url must be https (http only to this machine): ${url}`;
  return null;
}

const versions = new Map<string, string>();

export async function hubBody(
  url: string,
  res: Response,
): Promise<Record<string, unknown>> {
  const version = res.headers.get("x-hub-version");
  if (version && /^[\w.+-]{1,32}$/.test(version))
    versions.set(new URL(url).origin, version);
  try {
    const v = (await res.json()) as unknown;
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function hubVersionSeen(url: string): string | undefined {
  try {
    return versions.get(new URL(url).origin);
  } catch {
    return undefined;
  }
}

export const DEFAULT_HUB_URL = "https://hub.monsterorange.com";

export interface DefaultHubUrl {
  url: string;
  from: "distribution" | "default";
  ignored?: string;
}

export function defaultHubUrl(den: unknown, user: unknown = {}): DefaultHubUrl {
  const key = (c: unknown) =>
    (c as { hub?: { default_url?: unknown } } | null)?.hub?.default_url;
  const v = key(user) ?? key(den);
  const builtIn = { url: DEFAULT_HUB_URL, from: "default" as const };
  if (v === undefined || v === null || v === "") return builtIn;
  const url = typeof v === "string" ? v.trim().replace(/\/+$/, "") : "";
  if (!url || hubUrlProblem(url)) return { ...builtIn, ignored: String(v) };
  return { url, from: "distribution" };
}

export const HUB_NAMES_AUTHORS_FROM = "0.2.65";

export function hubTellsAgents(url: string): boolean {
  const parts = (v: string) =>
    /^(\d+)\.(\d+)\.(\d+)/.exec(v)?.slice(1).map(Number);
  const seen = parts(hubVersionSeen(url) ?? "");
  if (!seen) return false;
  const from = parts(HUB_NAMES_AUTHORS_FROM)!;
  const i = seen.findIndex((n, k) => n !== from[k]);
  return i < 0 || seen[i]! > from[i]!;
}
