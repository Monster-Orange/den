import type * as http from "http";
import {
  clearSessionCookies,
  readSessionCookie,
  sessionSetCookie,
  viewCookieNames,
} from "./session-cookie.js";

export function browserSession<S extends { via?: string }>(
  sessions: { lookup(id: string | undefined): S | null | undefined },
  req: http.IncomingMessage,
  port: number,
  secure: boolean,
): S | null | undefined {
  const raw = req.headers.cookie;
  const own = sessions.lookup(readSessionCookie(raw, port, secure));
  if (own && own.via !== "agent-view") return own;
  const seen = sessions.lookup(
    readSessionCookie(raw, port, secure, viewCookieNames(port)),
  );
  return seen?.via === "agent-view" ? seen : null;
}

export function sessionCookieFor(
  port: number,
  via: string,
  id: string,
  secure: boolean,
  viewMinutes: number,
): string {
  return via === "agent-view"
    ? sessionSetCookie(
        port,
        id,
        secure,
        viewCookieNames(port),
        viewMinutes * 60,
      )
    : sessionSetCookie(port, id, secure);
}

export function logoutCookies(
  port: number,
  secure: boolean,
  via: string | undefined,
): string[] {
  const view = clearSessionCookies(port, secure, viewCookieNames(port));
  return via === "agent-view"
    ? view
    : [...clearSessionCookies(port, secure), ...view];
}
