import {
  cliAuthHeaders,
  readWebSecret,
} from "../../../../src/shared/web/web-secret.js";
import {
  loginLink,
  mintLoginCode,
} from "../../../../src/shared/web/web-session.js";

export function signInUrl(
  stateDir: string,
  origin: string,
  next = "/",
): string {
  const secret = readWebSecret(stateDir);
  if (!secret) throw new Error(`no web.secret under the test's state dir yet`);
  return loginLink(origin, mintLoginCode(secret), next);
}

export function denAuth(stateDir: string): Record<string, string> {
  const h = cliAuthHeaders(stateDir);
  if (!h.Authorization)
    throw new Error(`no web.secret under the test's state dir yet`);
  return h;
}
