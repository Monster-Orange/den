import * as yaml from "yaml";
import * as fs from "fs";
import type { AgentRecord } from "../shared/agents/records.js";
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
  problem?: "bad_source" | "unreadable";
  reason?: string;
}

export function readAgentGithub(
  user: UserConfig,
  agentId?: string,
): AgentGithub {
  const den = githubBlock(user.agents?.github);
  const all: unknown = user.agents?.github_agents;
  if (agentId === undefined || all === undefined || all === null) return den;
  if (typeof all !== "object" || Array.isArray(all))
    return { ...den, token: "" };
  if (!Object.hasOwn(all, agentId)) return den;
  const own = (all as Record<string, unknown>)[agentId];
  return { ...den, ...githubBlock(own) };
}

function githubBlock(g: unknown): AgentGithub {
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

export function readAgentGithubFile(
  userConfigFile: string,
  agentId?: string,
): AgentGithub {
  try {
    return readAgentGithub(
      (yaml.parse(fs.readFileSync(userConfigFile, "utf-8")) ??
        {}) as UserConfig,
      agentId,
    );
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT" ? {} : { token: "" };
  }
}

export async function agentGithubEnv(
  source: string | undefined,
  env: NodeJS.ProcessEnv,
): Promise<AgentGithubEnv> {
  if (source === undefined) return { env: {}, pairs: [] };
  const guarded = (
    token: string,
    problem?: AgentGithubEnv["problem"],
    reason?: string,
  ): AgentGithubEnv => ({
    env: githubAgentEnv(
      token,
      env.DEN_PERSON_SSH_COMMAND || env.GIT_SSH_COMMAND,
    ),
    pairs: githubGitPairs(token),
    ...(problem ? { problem } : {}),
    ...(reason ? { reason } : {}),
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
  agentId?: string,
  rec?: Pick<AgentRecord, "githubToken">,
): Promise<{ pairs: [string, string][] }> {
  signIn.env = await withAgentOp(signIn.env, held, d);
  const gh = await withAgentGithub(signIn.env, held, d, agentId);
  signIn.env = gh.signInEnv;
  if (rec) rec.githubToken = gh.problem;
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
  agentId?: string,
): Promise<{
  signInEnv: Record<string, string>;
  pairs: [string, string][];
  warning?: string;
  problem?: AgentRecord["githubToken"];
}> {
  const source = readAgentGithubFile(d.userConfigFile(), agentId).token;
  const own = source !== readAgentGithubFile(d.userConfigFile()).token;
  const r = await agentGithubEnv(source, d.env);
  held.push(...Object.keys(r.env));
  return {
    signInEnv: { ...signInEnv, ...r.env },
    pairs: r.pairs,
    ...(r.problem
      ? {
          problem: {
            code: r.problem,
            reason: r.reason,
            ...(own ? { own } : {}),
          },
          warning: `the agents' GitHub token (agents.github.token) could not be used (${r.reason ?? r.problem}); the agent starts, and git and gh are refused by github.com rather than using your own login`,
        }
      : {}),
  };
}
