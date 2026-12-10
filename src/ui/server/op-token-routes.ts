import type * as http from "http";
import {
  opTokenView,
  removeOpToken,
  saveOpToken,
  type OpTokenView,
} from "../../secrets/op-token-file.js";
import { readUserConfig, writeUserConfig } from "../../shared/den-config.js";
import { getStateDir } from "../../shared/paths.js";

export interface OpTokenRouteDeps {
  isAgent: (req: http.IncomingMessage) => boolean;
  save: (token: string) => void;
  remove: () => boolean;
  view: () => OpTokenView;
  log?: (line: string) => void;
  readBody: (req: http.IncomingMessage) => Promise<string>;
  sendJson: (res: http.ServerResponse, body: unknown, status?: number) => void;
}

const TOKEN_RE = /^[\x21-\x7e]{1,4096}$/;

export function handleOpTokenRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: OpTokenRouteDeps,
): boolean {
  if (pathname !== "/api/secrets/op-token") return false;
  if (req.method !== "POST" && req.method !== "DELETE") return false;
  const refuse = (code: string, error: string, status: number) =>
    d.sendJson(res, { ok: false, code, error }, status);
  void (async () => {
    if (d.isAgent(req))
      return refuse(
        "person_only",
        "only a person changes the 1Password token",
        403,
      );
    if (req.method === "DELETE") {
      const removed = d.remove();
      if (removed) d.log?.("1Password token removed (by a person)");
      return d.sendJson(res, { ok: true, removed, op_token: d.view() });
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
    d.log?.("1Password token saved (by a person)");
    return d.sendJson(res, { ok: true, op_token: d.view() });
  })().catch(() => {
    if (!res.headersSent) refuse("not_saved", "not saved", 500);
  });
  return true;
}

export const opTokenNow = (): OpTokenView =>
  opTokenView(readUserConfig().secrets?.onepassword?.token, getStateDir());

const files = () => ({
  stateDir: getStateDir(),
  readUser: readUserConfig,
  writeUser: writeUserConfig,
});

export function handleOpTokenHere(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: Pick<OpTokenRouteDeps, "isAgent" | "log" | "readBody" | "sendJson">,
): boolean {
  return handleOpTokenRoute(req, res, pathname, {
    ...d,
    save: (token) => saveOpToken(token, files()),
    remove: () => removeOpToken(files()),
    view: opTokenNow,
  });
}
