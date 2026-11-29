import {
  SESSION_COOKIE_MAX_AGE_S,
  sessionCookieName,
} from "../../shared/web/web-session.js";

export const HOST_PREFIX = "__Host-";

export function sessionCookieNames(port: number): {
  secure: string;
  plain: string;
} {
  const plain = sessionCookieName(port);
  return { secure: `${HOST_PREFIX}${plain}`, plain };
}

export function sessionSetCookie(
  port: number,
  id: string,
  secure: boolean,
): string {
  const n = sessionCookieNames(port);
  const rest = `Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_COOKIE_MAX_AGE_S}`;
  return secure
    ? `${n.secure}=${id}; ${rest}; Secure`
    : `${n.plain}=${id}; ${rest}`;
}

export function clearSessionCookies(port: number, secure: boolean): string[] {
  const n = sessionCookieNames(port);
  const rest = "Path=/; HttpOnly; SameSite=Lax; Max-Age=0";
  return secure
    ? [`${n.secure}=; ${rest}; Secure`, `${n.plain}=; ${rest}; Secure`]
    : [`${n.plain}=; ${rest}`];
}

function cookieValue(raw: string, name: string): string | undefined {
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name)
      return part.slice(i + 1).trim();
  }
  return undefined;
}

export function readSessionCookie(
  raw: string | undefined,
  port: number,
  secure: boolean,
): string | undefined {
  if (!raw) return undefined;
  const n = sessionCookieNames(port);
  return cookieValue(raw, secure ? n.secure : n.plain);
}
