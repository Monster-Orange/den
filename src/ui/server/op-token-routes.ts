import type * as http from "http";
import {
  opTokenView,
  removeOpToken,
  saveOpToken,
  type OpTokenView,
} from "../../secrets/op-token-file.js";
import { readUserConfig, writeUserConfig } from "../../shared/den-config.js";
import { getStateDir } from "../../shared/paths.js";
import { handleTokenRoute, type TokenRouteDeps } from "./token-route.js";

export type OpTokenRouteDeps = TokenRouteDeps<OpTokenView>;

export const handleOpTokenRoute = (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: OpTokenRouteDeps,
): boolean =>
  handleTokenRoute(req, res, pathname, d, {
    path: "/api/secrets/op-token",
    key: "op_token",
    what: "1Password token",
  });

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
