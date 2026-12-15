import { execFileSync } from "child_process";
import {
  AGENT_GIT_EMAIL_DEFAULT,
  AGENT_GIT_NAME_DEFAULT,
} from "../shared/agents/git-signing.js";
import type { AgentsCommitter } from "../shared/agents/agents-committer.js";

function gitSays(root: string, env: NodeJS.ProcessEnv, key: string): boolean {
  try {
    return !!execFileSync("git", ["-C", root, "config", "--get", key], {
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return false;
  }
}

export function ownIdentity(
  root: string,
  env: NodeJS.ProcessEnv,
  who: AgentsCommitter | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [part, envName, setting, fallback] of [
    ["name", "NAME", who?.name, AGENT_GIT_NAME_DEFAULT],
    ["email", "EMAIL", who?.email, AGENT_GIT_EMAIL_DEFAULT],
  ] as const) {
    const own =
      env[`GIT_AUTHOR_${envName}`] && env[`GIT_COMMITTER_${envName}`]
        ? true
        : gitSays(root, env, `user.${part}`) ||
          (gitSays(root, env, `author.${part}`) &&
            gitSays(root, env, `committer.${part}`));
    const value = setting ?? (own ? undefined : fallback);
    if (value === undefined) continue;
    out[`GIT_AUTHOR_${envName}`] = value;
    out[`GIT_COMMITTER_${envName}`] = value;
  }
  return out;
}
