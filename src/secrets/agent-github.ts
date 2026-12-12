import * as yaml from "yaml";
import * as fs from "fs";
import type { UserConfig } from "../shared/den-config.js";
import {
  opTokenSourceError,
  parseOpTokenSource,
  readOpToken,
} from "./stores/op-token.js";

export const GITHUB_TOKEN_ENV = "GH_TOKEN";

export interface AgentGithub {
  token?: string;
}

export interface AgentGithubEnv {
  env: Record<string, string>;
  pairs: [string, string][];
  problem?: "bad_source" | "unreadable";
}

const HOST = "https://github.com";
const HELPER =
  '!f() { test "$1" = get && echo username=x-access-token && echo "password=$GH_TOKEN"; }; f';

export function githubGitPairs(): [string, string][] {
  return [
    [`credential.${HOST}.helper`, ""],
    [`credential.${HOST}.helper`, HELPER],
    [`url.${HOST}/.insteadOf`, "git@github.com:"],
    [`url.${HOST}/.insteadOf`, "ssh://git@github.com/"],
  ];
}

export function readAgentGithub(user: UserConfig): AgentGithub {
  const g = user.agents?.github;
  const token =
    typeof g === "object" && g !== null
      ? (g as { token?: unknown }).token
      : undefined;
  return typeof token === "string" ? { token } : {};
}

export function readAgentGithubFile(userConfigFile: string): AgentGithub {
  try {
    return readAgentGithub(
      (yaml.parse(fs.readFileSync(userConfigFile, "utf-8")) ??
        {}) as UserConfig,
    );
  } catch {
    return {};
  }
}

export async function agentGithubEnv(
  source: string | undefined,
  env: NodeJS.ProcessEnv,
): Promise<AgentGithubEnv> {
  if (source === undefined) return { env: {}, pairs: [] };
  if (opTokenSourceError(source) !== null)
    return { env: {}, pairs: [], problem: "bad_source" };
  try {
    const r = await readOpToken(parseOpTokenSource(source), { env });
    if (r.ok)
      return {
        env: { [GITHUB_TOKEN_ENV]: r.token },
        pairs: githubGitPairs(),
      };
  } catch {
    // an unreadable source is reported, never replaced by the person's login
  }
  return { env: {}, pairs: [], problem: "unreadable" };
}

export async function withAgentGithub(
  signInEnv: Record<string, string>,
  held: string[],
  d: { userConfigFile: () => string; env: NodeJS.ProcessEnv },
): Promise<{
  signInEnv: Record<string, string>;
  pairs: [string, string][];
  warning?: string;
}> {
  const r = await agentGithubEnv(
    readAgentGithubFile(d.userConfigFile()).token,
    d.env,
  );
  held.push(...Object.keys(r.env));
  return {
    signInEnv: { ...signInEnv, ...r.env },
    pairs: r.pairs,
    ...(r.problem
      ? {
          warning: `the agents' GitHub token (agents.github.token) could not be used (${r.problem}); the agent starts without it and does not fall back to your account`, // words-ok: GitHub's own word
        }
      : {}),
  };
}
