import type * as http from "http";
import { createHash, timingSafeEqual } from "crypto";
import { pathMatches } from "./route-classes.js";

export const CSRF_HEADER = "x-den-csrf";
export const CSRF_PARAM = "csrf";

export const CSRF_REFUSAL = {
  ok: false as const,
  status: 403 as const,
  code: "csrf" as const,
  error:
    "The request is missing this page's CSRF token; reload the page and try again.",
};

export const CSRF_GET_EXEMPT: Readonly<Record<string, string>> = {
  "/auth":
    "the one-time sign-in code, derived from web.secret, is the credential",
  "/api/github/signin/:id":
    "the GitHub sign-in poll: its unguessable flow id is the credential",
  "/api/signin/code/:id":
    "the code request's poll: its own unguessable id is the credential, never the code",
};

export function same(a: string, b: string): boolean {
  const x = createHash("sha256").update(a).digest();
  const y = createHash("sha256").update(b).digest();
  return timingSafeEqual(x, y);
}

export function header(
  req: http.IncomingMessage,
  name: string,
): string | undefined {
  const v = req.headers[name];
  return Array.isArray(v) ? v[0] : v;
}

export function searchWithoutCsrf(target: string): string {
  const params = new URL(target, "http://localhost").searchParams;
  params.delete(CSRF_PARAM);
  return params.size ? `?${params}` : "";
}

export function getTokenRefusal(
  req: http.IncomingMessage,
  reqUrl: URL,
  session: { csrf: string } | null | undefined,
): typeof CSRF_REFUSAL | null {
  if (Object.keys(CSRF_GET_EXEMPT).some((r) => pathMatches(r, reqUrl.pathname)))
    return null;
  const token = header(req, CSRF_HEADER) ?? reqUrl.searchParams.get(CSRF_PARAM);
  return token && session && same(token, session.csrf) ? null : CSRF_REFUSAL;
}
