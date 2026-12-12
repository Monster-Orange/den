import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../shared/atomic-write.js";
import type { UserConfig } from "../shared/den-config.js";

export const GITHUB_TOKEN_FILE = "agents-github-token";

export interface GithubTokenFileDeps {
  stateDir: string;
  readUser: () => UserConfig;
  writeUser: (user: UserConfig) => void;
}

export interface GithubTokenView {
  set: boolean;
  saved: boolean;
}

type Block = Record<string, unknown>;

const filePath = (stateDir: string) => path.join(stateDir, GITHUB_TOKEN_FILE);

const blockOf = (user: UserConfig): Block => {
  const g = user.agents?.github;
  return typeof g === "object" && g !== null && !Array.isArray(g)
    ? { ...(g as Block) }
    : {};
};

export function githubTokenView(
  raw: unknown,
  stateDir: string,
): GithubTokenView {
  const set = raw !== undefined && raw !== null;
  return { set, saved: raw === `file:${filePath(stateDir)}` };
}

export function saveGithubToken(
  token: string,
  d: GithubTokenFileDeps,
): void {
  const user = d.readUser();
  const file = filePath(d.stateDir);
  writeFileAtomic(file, `${token}\n`, { mode: 0o600 });
  d.writeUser({
    ...user,
    agents: {
      ...user.agents,
      github: { ...blockOf(user), token: `file:${file}` },
    },
  });
}

export function removeGithubToken(d: GithubTokenFileDeps): boolean {
  const user = d.readUser();
  const file = filePath(d.stateDir);
  const block = blockOf(user);
  const ours = githubTokenView(block.token, d.stateDir).saved;
  if (ours) {
    delete block.token;
    d.writeUser({ ...user, agents: { ...user.agents, github: block } });
  }
  fs.rmSync(file, { force: true });
  return ours;
}
