import { execFile } from "child_process";
import * as os from "os";
import { agentGithubEnv, readAgentGithub } from "../secrets/agent-github.js";
import { applyEnvHold, DEFAULT_ENV_HOLD } from "../shared/agents/env-hold.js";
import { listRecords } from "../shared/agents/records.js";
import { withSessionPath } from "../shared/agents/runtimes.js";
import { readUserConfig, type UserConfig } from "../shared/den-config.js";
import { getStateDir } from "../shared/paths.js";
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
    | "header"
    | "redirect"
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
  header:
    "Your git config sends its own header to part of github.com, which beats the agents' token there: remove it",
  redirect:
    "Your git config lets git follow redirects under part of github.com, which is off for agents: remove it",
  rewrite:
    "Your git config rewrites GitHub's https addresses to SSH, which is off for agents: they can't fetch or push until that line is removed",
};

function gitConfigRows(
  env: NodeJS.ProcessEnv,
  pattern: string,
): Promise<[string, string | undefined][]> {
  return new Promise((resolve) => {
    execFile(
      "git",
      ["config", "--get-regexp", pattern],
      { env, cwd: os.tmpdir(), timeout: WHOAMI_TIMEOUT_MS },
      (_err, stdout) => {
        resolve(
          String(stdout ?? "")
            .split("\n")
            .map((l): [string, string | undefined] => {
              const [key, value] = l.split(" ");
              return [key!, value];
            }),
        );
      },
    );
  });
}

async function httpsToSsh(env: NodeJS.ProcessEnv): Promise<string | undefined> {
  const rows = await gitConfigRows(env, "^url\\..*\\.(push)?insteadof$");
  return rows.find(
    ([key, value]) =>
      value?.startsWith("https://github.com") &&
      !key.startsWith("url.https://"),
  )?.[0];
}

const UNDER_GITHUB =
  /^http\.https:\/\/([^/@]+@(gist\.)?github\.com(:443)?(\/.*)?|(gist\.)?github\.com(:443)?\/[^/]+.*)\.[a-z]+$/i;

async function underGithub(
  env: NodeJS.ProcessEnv,
  name: "extraheader" | "followredirects",
): Promise<string | undefined> {
  const rows = await gitConfigRows(env, `^http\\..*\\.${name}$`);
  return rows.find(
    ([key, value]) =>
      UNDER_GITHUB.test(key) &&
      (name === "extraheader" ||
        /^(true|yes|on|1|initial)$/i.test(value ?? "")),
  )?.[0];
}

export async function agentGithubAccount(i: {
  source: string | undefined;
  env: NodeJS.ProcessEnv;
}): Promise<GithubAccount> {
  if (i.source === undefined) return { code: "own" };
  const r = await agentGithubEnv(i.source, i.env);
  if (r.problem)
    return {
      code: "unreadable",
      ...(r.reason ? { reason: r.reason } : {}),
    };
  const from: Record<string, string> = {};
  for (const [k, v] of Object.entries(withSessionPath(i.env)))
    if (v !== undefined) from[k] = v;
  const env = { ...applyEnvHold(from, DEFAULT_ENV_HOLD), ...r.env };
  const theirs = { ...i.env, PATH: env.PATH };
  const header = await underGithub(theirs, "extraheader");
  if (header) return { code: "header", reason: header };
  const redirect = await underGithub(theirs, "followredirects");
  if (redirect) return { code: "redirect", reason: redirect };
  const rewrite = await httpsToSsh(theirs);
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

function ownIdentityIds(user: UserConfig): string[] {
  const all: unknown = user.agents?.github_agents;
  return typeof all === "object" && all !== null ? Object.keys(all) : [];
}

function unknownAgentCheck(agentId: string): OnboardCheck {
  return {
    id: `agents:github:${agentId}`,
    status: "warn",
    code: "unknown_agent",
    detail: `agents.github_agents.${agentId}: no agent has this id, so this identity is unused`,
  };
}

export async function githubIdentityRows(
  env: NodeJS.ProcessEnv = process.env,
  readUser: () => UserConfig = readUserConfig,
): Promise<{ checks: OnboardCheck[]; lines: string[] }> {
  const row = async (agentId?: string): Promise<OnboardCheck> => {
    let source: string | undefined;
    try {
      source = readAgentGithub(readUser(), agentId).token;
    } catch {
      source = "";
    }
    const check = githubAccountCheck(await agentGithubAccount({ source, env }));
    return agentId === undefined
      ? check
      : {
          ...check,
          id: `agents:github:${agentId}`,
          detail: `${agentId}, its own identity: ${check.detail}`,
        };
  };
  let ids: string[] = [];
  try {
    ids = ownIdentityIds(readUser());
  } catch {
    ids = [];
  }
  const known = new Set(
    ids.length ? listRecords(getStateDir()).map((r) => r.id) : [],
  );
  const checks = await Promise.all([
    row(),
    ...ids.map((id) => (known.has(id) ? row(id) : unknownAgentCheck(id))),
  ]);
  return {
    checks,
    lines: checks.map((c) =>
      c.settings ? `${c.detail} (Settings › Secrets: ${c.settings})` : c.detail,
    ),
  };
}
