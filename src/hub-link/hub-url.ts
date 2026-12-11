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
