import type * as http from "http";
import {
  githubTokenView,
  removeGithubToken,
  saveGithubToken,
  type GithubTokenView,
} from "../../secrets/github-token-file.js";
import { readAgentGithub } from "../../secrets/agent-github.js";
import { readUserConfig, writeUserConfig } from "../../shared/den-config.js";
import { getStateDir } from "../../shared/paths.js";

export interface GithubTokenRouteDeps {
  isAgent: (req: http.IncomingMessage) => boolean;
  save: (token: string) => void;
  remove: () => boolean;
  view: () => GithubTokenView;
  log?: (line: string) => void;
  readBody: (req: http.IncomingMessage) => Promise<string>;
  sendJson: (res: http.ServerResponse, body: unknown, status?: number) => void;
}

const TOKEN_RE = /^[\x21-\x7e]{1,4096}$/;

export function handleGithubTokenRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: GithubTokenRouteDeps,
): boolean {
  if (pathname !== "/api/secrets/github-token") return false;
  if (req.method !== "POST" && req.method !== "DELETE") return false;
  const refuse = (code: string, error: string, status: number) =>
    d.sendJson(res, { ok: false, code, error }, status);
  void (async () => {
    if (d.isAgent(req))
      return refuse(
        "person_only",
        "only a person changes the agents' GitHub token",
        403,
      );
    if (req.method === "DELETE") {
      const removed = d.remove();
      if (removed) d.log?.("agents' GitHub token removed (by a person)");
      return d.sendJson(res, { ok: true, removed, github_token: d.view() });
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
    d.log?.("agents' GitHub token saved (by a person)");
    return d.sendJson(res, { ok: true, github_token: d.view() });
  })().catch(() => {
    if (!res.headersSent) refuse("not_saved", "not saved", 500);
  });
  return true;
}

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
