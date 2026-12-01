const LOOPBACK_HOST = /^(localhost|127(\.\d{1,3}){3}|::1)$/;

export function sameMcpUrl(had: unknown, now: string): boolean {
  if (had === now) return true;
  if (typeof had !== "string") return false;
  let a: URL, b: URL;
  try {
    a = new URL(had);
    b = new URL(now);
  } catch {
    return false;
  }
  const host = (u: URL) => u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const loop = (u: URL) => LOOPBACK_HOST.test(host(u));
  const trail = (p: string) => p.replace(/\/+$/, "") || "/";
  return (
    (host(a) === host(b) || (loop(a) && loop(b))) &&
    a.protocol === b.protocol &&
    a.port === b.port &&
    trail(a.pathname) === trail(b.pathname) &&
    a.search === b.search
  );
}
