import type * as http from "http";

export function nonCanonicalLoopback(
  req: http.IncomingMessage,
  loopbackNames: readonly string[],
): boolean {
  const h = String(req.headers.host ?? "")
    .toLowerCase()
    .replace(/:\d+$/, "");
  return h !== "localhost" && loopbackNames.includes(h);
}
