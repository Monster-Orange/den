import type * as http from "http";
import { shellPathTimeoutMs } from "../../shared/den-config.js";
import { getStateDir } from "../../shared/paths.js";
import { provenPersonOf } from "../../sign-in/request-guard.js";
import {
  asRequest,
  loadLoginEnv,
  type LoginEnvStatus,
} from "../../shared/process/login-env.js";

export const inPersonRequest = <T>(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  fn: () => T,
): T =>
  asRequest(
    () => !res.writableEnded && !res.destroyed && provenPersonOf(req),
    fn,
  );

export function readLoginEnvNow(): Promise<LoginEnvStatus> {
  return loadLoginEnv({
    timeoutMs: shellPathTimeoutMs(),
    stateDir: getStateDir(),
  });
}

export function handleLoginEnvRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: {
    isAgent: (req: http.IncomingMessage) => boolean;
    sendJson: (
      res: http.ServerResponse,
      body: unknown,
      status?: number,
    ) => void;
  },
): boolean {
  if (pathname !== "/api/login-env/read" || req.method !== "POST") return false;
  if (d.isAgent(req)) {
    d.sendJson(res, { ok: false, code: "person_only" }, 403);
    return true;
  }
  void readLoginEnvNow().then((s) => d.sendJson(res, { ok: true, ...s }));
  return true;
}
