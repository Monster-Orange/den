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

export function noteHubVersion(url: string, version: string | null): void {
  if (version && /^[\w.+-]{1,32}$/.test(version))
    versions.set(new URL(url).origin, version);
}

export function hubVersionSeen(url: string): string | undefined {
  try {
    return versions.get(new URL(url).origin);
  } catch {
    return undefined;
  }
}
