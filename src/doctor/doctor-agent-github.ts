import { execFile } from "child_process";
import * as os from "os";
import { agentGithubEnv, readAgentGithub } from "../secrets/agent-github.js";
import { applyEnvHold, DEFAULT_ENV_HOLD } from "../shared/agents/env-hold.js";
import { withSessionPath } from "../shared/agents/runtimes.js";
import { readUserConfig } from "../shared/den-config.js";
import type { OnboardCheck } from "./doctor-onboard.js";

export const GITHUB_ACCESS_SETTINGS_LINK = "/settings?q=github";
const WHOAMI_TIMEOUT_MS = 15_000;
const REFUSED = /HTTP 401|Bad credentials/i;

export interface GithubAccount {
  code:
    | "own"
    | "account"
    | "unreadable"
    | "unauthorized"
    | "unchecked"
    | "netrc"
    | "rewrite";
  login?: string;
  reason?: string;
}

const DETAIL: Record<Exclude<GithubAccount["code"], "account">, string> = {
  own: "Agents act on GitHub as you (no machine login is set)",
  unreadable:
    "The agents' GitHub token could not be read: git and gh are refused for agents",
  unauthorized: "The agents' GitHub token was refused by GitHub (401)",
  unchecked:
    "Could not ask GitHub who the agents' token is (gh missing, no network or timed out)",
  netrc: "git is refused by github.com for agents",
  rewrite:
    "Your git config rewrites GitHub's https addresses to SSH, which is off for agents: they can't fetch or push until that line is removed",
};

function httpsToSsh(env: NodeJS.ProcessEnv): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(
      "git",
      ["config", "--get-regexp", "^url\\..*\\.(push)?insteadof$"],
      { env, cwd: os.tmpdir(), timeout: WHOAMI_TIMEOUT_MS },
      (_err, stdout) => {
        const found = String(stdout ?? "")
          .split("\n")
          .map((l) => l.split(" "))
          .find(
            ([key, value]) =>
              value?.startsWith("https://github.com") &&
              !key!.startsWith("url.https://"),
          );
        resolve(found?.[0]);
      },
    );
  });
}

export async function agentGithubAccount(i: {
  source: string | undefined;
  env: NodeJS.ProcessEnv;
}): Promise<GithubAccount> {
  if (i.source === undefined) return { code: "own" };
  const r = await agentGithubEnv(i.source, i.env);
  if (r.problem)
    return {
      code: r.problem === "netrc" ? "netrc" : "unreadable",
      ...(r.reason ? { reason: r.reason } : {}),
    };
  const from: Record<string, string> = {};
  for (const [k, v] of Object.entries(withSessionPath(i.env)))
    if (v !== undefined) from[k] = v;
  const env = { ...applyEnvHold(from, DEFAULT_ENV_HOLD), ...r.env };
  const rewrite = await httpsToSsh({ ...i.env, PATH: env.PATH });
  if (rewrite) return { code: "rewrite", reason: rewrite };
  return new Promise((resolve) => {
    execFile(
      "gh",
      ["api", "user", "--jq", ".login"],
      { env, timeout: WHOAMI_TIMEOUT_MS },
      (err, stdout, stderr) => {
        const login = String(stdout ?? "").trim();
        if (!err && login) return resolve({ code: "account", login });
        resolve({
          code: REFUSED.test(String(stderr ?? ""))
            ? "unauthorized"
            : "unchecked",
        });
      },
    ).stdin?.end();
  });
}

export function githubAccountCheck(a: GithubAccount): OnboardCheck {
  const bad = a.code !== "own" && a.code !== "account";
  return {
    id: "agents-github",
    status: bad ? "warn" : "ok",
    code: a.code,
    detail:
      a.code === "account"
        ? `Agents act on GitHub as: ${a.login}`
        : a.reason
          ? `${DETAIL[a.code]} (${a.reason})`
          : DETAIL[a.code],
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
    source = "";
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
