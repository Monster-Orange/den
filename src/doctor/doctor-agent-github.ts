import { execFile } from "child_process";
import { agentGithubEnv, readAgentGithub } from "../secrets/agent-github.js";
import { applyEnvHold, DEFAULT_ENV_HOLD } from "../shared/agents/env-hold.js";
import { withSessionPath } from "../shared/agents/runtimes.js";
import { readUserConfig } from "../shared/den-config.js";
import type { OnboardCheck } from "./doctor-onboard.js";

export const GITHUB_ACCESS_SETTINGS_LINK = "/settings?q=github";
const WHOAMI_TIMEOUT_MS = 15_000;

export interface GithubAccount {
  code: "own" | "account" | "unreadable" | "unauthorized";
  login?: string;
}

export async function agentGithubAccount(i: {
  source: string | undefined;
  env: NodeJS.ProcessEnv;
}): Promise<GithubAccount> {
  if (i.source === undefined) return { code: "own" };
  const r = await agentGithubEnv(i.source, i.env);
  if (r.problem) return { code: "unreadable" };
  const from: Record<string, string> = {};
  for (const [k, v] of Object.entries(withSessionPath(i.env)))
    if (v !== undefined) from[k] = v;
  const env = { ...applyEnvHold(from, DEFAULT_ENV_HOLD), ...r.env };
  return new Promise((resolve) => {
    execFile(
      "gh",
      ["api", "user", "--jq", ".login"],
      { env, timeout: WHOAMI_TIMEOUT_MS },
      (err, stdout) => {
        const login = String(stdout ?? "").trim();
        resolve(
          err || !login
            ? { code: "unauthorized" }
            : { code: "account", login },
        );
      },
    ).stdin?.end();
  });
}

export function githubAccountCheck(a: GithubAccount): OnboardCheck {
  const bad = a.code === "unreadable" || a.code === "unauthorized";
  const detail =
    a.code === "account"
      ? `Agents act on GitHub as: ${a.login}`
      : a.code === "own"
        ? "Agents act on GitHub as your own account (no machine account is set)" // words-ok: GitHub's own word
        : a.code === "unreadable"
          ? "The agents' GitHub token could not be read: agents start without it"
          : "The agents' GitHub token was refused by GitHub (401)";
  return {
    id: "agents-github",
    status: bad ? "warn" : "ok",
    code: a.code,
    detail,
    ...(bad ? { settings: GITHUB_ACCESS_SETTINGS_LINK } : {}),
  };
}

export async function githubIdentityRows(
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ checks: OnboardCheck[]; lines: string[] }> {
  let source: string | undefined;
  try {
    source = readAgentGithub(readUserConfig()).token;
  } catch {
    source = undefined;
  }
  const check = githubAccountCheck(await agentGithubAccount({ source, env }));
  return {
    checks: [check],
    lines: [
      check.settings
        ? `${check.detail} (Settings › Secrets: ${check.settings})`
        : check.detail,
    ],
  };
}
