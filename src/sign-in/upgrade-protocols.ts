import type * as http from "http";

export const CSRF_PROTOCOL_PREFIX = "den.csrf.";

export function csrfFromProtocols(
  req: http.IncomingMessage,
): string | undefined {
  const raw = req.headers["sec-websocket-protocol"];
  const all = (Array.isArray(raw) ? raw.join(",") : (raw ?? ""))
    .split(",")
    .map((s) => s.trim());
  const p = all.find((s) => s.startsWith(CSRF_PROTOCOL_PREFIX));
  return p ? p.slice(CSRF_PROTOCOL_PREFIX.length) : undefined;
}
