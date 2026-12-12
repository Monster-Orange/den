import type * as http from "http";
import { readAgentGithub } from "../../secrets/agent-github.js";
import {
  githubTokenView,
  removeGithubToken,
  saveGithubToken,
  type GithubTokenView,
} from "../../secrets/github-token-file.js";
import { readUserConfig, writeUserConfig } from "../../shared/den-config.js";
import { getStateDir } from "../../shared/paths.js";
import { handleTokenRoute, type TokenRouteDeps } from "./token-route.js";

export type GithubTokenRouteDeps = TokenRouteDeps<GithubTokenView>;

export const handleGithubTokenRoute = (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: GithubTokenRouteDeps,
): boolean =>
  handleTokenRoute(req, res, pathname, d, {
    path: "/api/secrets/github-token",
    key: "github_token",
    what: "agents' GitHub token",
  });

export const githubTokenNow = (): GithubTokenView =>
  githubTokenView(readAgentGithub(readUserConfig()).token, getStateDir());

const files = () => ({
  stateDir: getStateDir(),
  readUser: readUserConfig,
  writeUser: writeUserConfig,
});

export function handleGithubTokenHere(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: Pick<GithubTokenRouteDeps, "isAgent" | "log" | "readBody" | "sendJson">,
): boolean {
  return handleGithubTokenRoute(req, res, pathname, {
    ...d,
    save: (token) => saveGithubToken(token, files()),
    remove: () => removeGithubToken(files()),
    view: githubTokenNow,
  });
}
