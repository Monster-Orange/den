import * as yaml from "yaml";
import { execFile } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { withSessionPath } from "../shared/agents/runtimes.js";
import type { UserConfig } from "../shared/den-config.js";
import { withAgentOp } from "./agent-op.js";
import {
  githubAgentEnv,
  githubGitPairs,
  NO_GITHUB_TOKEN,
} from "../shared/agents/github-guard.js";
import {
  opTokenSourceError,
  parseOpTokenSource,
  readOpToken,
} from "./stores/op-token.js";

export { githubGitPairs };

export interface AgentGithub {
  token?: string;
  name?: string;
  email?: string;
  signingKey?: string;
}

export interface AgentGithubEnv {
  env: Record<string, string>;
  pairs: [string, string][];
  problem?: "bad_source" | "unreadable" | "netrc";
  reason?: string;
}

export function readAgentGithub(user: UserConfig): AgentGithub {
  const g: unknown = user.agents?.github;
  if (g === undefined || g === null) return {};
  if (typeof g !== "object" || Array.isArray(g)) return { token: "" };
  const block = g as Record<string, unknown>;
  const out: AgentGithub = {};
  if (block.token !== undefined && block.token !== null)
    out.token = typeof block.token === "string" ? block.token : "";
  for (const [from, to] of [
    ["name", "name"],
    ["email", "email"],
    ["signing_key", "signingKey"],
  ] as const) {
    const v = block[from];
    if (typeof v === "string") out[to] = v;
  }
  return out;
}

export function readAgentGithubFile(userConfigFile: string): AgentGithub {
  try {
    return readAgentGithub(
      (yaml.parse(fs.readFileSync(userConfigFile, "utf-8")) ??
        {}) as UserConfig,
    );
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT" ? {} : { token: "" };
  }
}

const NETRC_REASON =
  "git older than 2.46 would send the github.com login in ~/.netrc: update git, or remove that login";

function netrcNamesGithub(home: string): boolean {
  try {
    return /(^|\s)(default(\s|$)|machine\s+(gist\.)?github\.com(\s|$))/i.test(
      fs.readFileSync(path.join(home, ".netrc"), "utf-8"),
    );
  } catch (e) {
    return (e as NodeJS.ErrnoException).code !== "ENOENT";
  }
}

function netrcBeatsToken(env: NodeJS.ProcessEnv): Promise<boolean> {
  if (!netrcNamesGithub(env.HOME || os.homedir()))
    return Promise.resolve(false);
  return new Promise((resolve) => {
    execFile(
      "git",
      ["--version"],
      { env: withSessionPath(env), timeout: 10_000 },
      (err, stdout) => {
        const v = /(\d+)\.(\d+)/.exec(err ? "" : String(stdout));
        resolve(!v || Number(v[1]) * 1000 + Number(v[2]) < 2046);
      },
    );
  });
}

export async function agentGithubEnv(
  source: string | undefined,
  env: NodeJS.ProcessEnv,
): Promise<AgentGithubEnv> {
  if (source === undefined) return { env: {}, pairs: [] };
  const netrc = await netrcBeatsToken(env);
  const guarded = (
    token: string,
    problem?: AgentGithubEnv["problem"],
    reason?: string,
  ): AgentGithubEnv => ({
    env: githubAgentEnv(
      token,
      env.DEN_PERSON_SSH_COMMAND || env.GIT_SSH_COMMAND,
    ),
    pairs: githubGitPairs(netrc),
    ...(problem || netrc ? { problem: problem ?? "netrc" } : {}),
    ...(reason || netrc ? { reason: reason ?? NETRC_REASON } : {}),
  });
  const shape = opTokenSourceError(source);
  if (shape !== null)
    return guarded(
      NO_GITHUB_TOKEN,
      "bad_source",
      `agents.github.token ${shape}`,
    );
  const r = await readOpToken(parseOpTokenSource(source), { env }).catch(
    () => null,
  );
  return r?.ok
    ? guarded(r.token)
    : guarded(NO_GITHUB_TOKEN, "unreadable", r?.reason);
}

export async function withAgentSecrets(
  signIn: { env: Record<string, string>; warning?: string },
  held: string[],
  d: { userConfigFile: () => string; env: NodeJS.ProcessEnv },
): Promise<{ pairs: [string, string][] }> {
  signIn.env = await withAgentOp(signIn.env, held, d);
  const gh = await withAgentGithub(signIn.env, held, d);
  signIn.env = gh.signInEnv;
  if (gh.warning)
    signIn.warning = signIn.warning
      ? `${signIn.warning}; ${gh.warning}`
      : gh.warning;
  return { pairs: gh.pairs };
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
          warning:
            r.problem === "netrc"
              ? `${r.reason}; the agent starts, and git is refused by github.com rather than using your own login`
              : `the agents' GitHub token (agents.github.token) could not be used (${r.reason ?? r.problem}); the agent starts, and git and gh are refused by github.com rather than using your own login`,
        }
      : {}),
  };
}
