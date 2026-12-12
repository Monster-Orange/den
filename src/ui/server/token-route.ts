import type * as http from "http";

export interface TokenRouteDeps<V> {
  isAgent: (req: http.IncomingMessage) => boolean;
  save: (token: string) => void;
  remove: () => boolean;
  view: () => V;
  log?: (line: string) => void;
  readBody: (req: http.IncomingMessage) => Promise<string>;
  sendJson: (res: http.ServerResponse, body: unknown, status?: number) => void;
}

export interface TokenRouteSpec {
  path: string;
  key: string;
  what: string;
}

const TOKEN_RE = /^[\x21-\x7e]{1,4096}$/;

export function handleTokenRoute<V>(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: TokenRouteDeps<V>,
  spec: TokenRouteSpec,
): boolean {
  if (pathname !== spec.path) return false;
  if (req.method !== "POST" && req.method !== "DELETE") return false;
  const refuse = (code: string, error: string, status: number) =>
    d.sendJson(res, { ok: false, code, error }, status);
  void (async () => {
    if (d.isAgent(req))
      return refuse("person_only", `only a person changes the ${spec.what}`, 403);
    if (req.method === "DELETE") {
      const removed = d.remove();
      if (removed) d.log?.(`${spec.what} removed (by a person)`);
      return d.sendJson(res, { ok: true, removed, [spec.key]: d.view() });
    }
    let token: unknown;
    try {
      token = (JSON.parse(await d.readBody(req)) as { token?: unknown })?.token;
    } catch {
      token = undefined;
    }
    const value = typeof token === "string" ? token.trim() : "";
    if (!TOKEN_RE.test(value))
      return refuse("bad_token", "the token is one word on one line", 400);
    d.save(value);
    d.log?.(`${spec.what} saved (by a person)`);
    return d.sendJson(res, { ok: true, [spec.key]: d.view() });
  })().catch(() => {
    if (!res.headersSent) refuse("not_saved", "not saved", 500);
  });
  return true;
}
