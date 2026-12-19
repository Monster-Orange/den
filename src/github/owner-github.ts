import { execFileSync } from "child_process";
import { readUserConfig, writeUserConfig } from "../shared/den-config.js";
import { parseGithubName } from "../sign-in/web-session.js";
import {
  githubDisplayName,
  readWebOwner,
  setWebOwnerName,
  type WebOwner,
} from "../sign-in/web-owner.js";

export interface GhUser {
  login: string;
  name?: string;
}

export interface OwnerGithubDeps {
  ghUser?: () => GhUser | null;
  ghLogin?: () => string | null;
  ownerLinked?: () => boolean;
  readOwner?: () => WebOwner | null;
  setOwnerName?: (login: string, name: string) => void;
  read?: typeof readUserConfig;
  write?: typeof writeUserConfig;
}

export function ghUser(
  env: NodeJS.ProcessEnv = process.env,
  bin = "gh",
): GhUser | null {
  try {
    const out = execFileSync(
      bin,
      ["api", "user", "--jq", '[.login, (.name // "")] | @tsv'],
      {
        env,
        timeout: 8_000,
        stdio: ["ignore", "pipe", "ignore"],
        encoding: "utf-8",
      },
    );
    const [first = "", ...rest] = out.replace(/\n+$/, "").split("\t");
    const login = parseGithubName(first.trim(), "web.owner_github", "gh");
    if (!login) return null;
    const name = githubDisplayName(rest.join(" "));
    return { login, ...(name ? { name } : {}) };
  } catch {
    return null;
  }
}

export function ghLogin(env: NodeJS.ProcessEnv = process.env): string | null {
  return ghUser(env)?.login ?? null;
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export type OwnerGithubResult =
  | { state: "linked" }
  | { state: "set"; login: string }
  | { state: "recorded"; login: string }
  | { state: "none" };

export function recordOwnerGithub(
  deps: OwnerGithubDeps = {},
): OwnerGithubResult {
  const gh = (): GhUser | null => {
    if (deps.ghUser) return deps.ghUser();
    if (deps.ghLogin) {
      const login = deps.ghLogin();
      return login ? { login } : null;
    }
    return ghUser();
  };
  try {
    if ((deps.ownerLinked ?? (() => readWebOwner() !== null))()) {
      const owner = (
        deps.readOwner ?? (deps.ownerLinked ? () => null : () => readWebOwner())
      )();
      if (owner && !owner.name) {
        const u = gh();
        if (u?.name && same(u.login, owner.login))
          (deps.setOwnerName ?? ((l, n) => void setWebOwnerName(l, n)))(
            u.login,
            u.name,
          );
      }
      return { state: "linked" };
    }
    const read = deps.read ?? readUserConfig;
    const cfg = read();
    const web = { ...((cfg as { web?: Record<string, unknown> }).web ?? {}) };
    let set: string | undefined;
    try {
      set = parseGithubName(
        web.owner_github,
        "web.owner_github",
        "config/local/user.yml",
      );
    } catch {
      return { state: "none" };
    }
    if (set) {
      if (!githubDisplayName(web.owner_github_name)) {
        const u = gh();
        if (u?.name && same(u.login, set)) {
          web.owner_github_name = u.name;
          (deps.write ?? writeUserConfig)({ ...cfg, web } as typeof cfg);
        }
      }
      return { state: "set", login: set };
    }
    const u = gh();
    if (!u) return { state: "none" };
    web.owner_github = u.login;
    if (u.name) web.owner_github_name = u.name;
    else delete web.owner_github_name;
    (deps.write ?? writeUserConfig)({ ...cfg, web } as typeof cfg);
    return { state: "recorded", login: u.login };
  } catch {
    return { state: "none" };
  }
}

export function ownerGithubLine(
  r: OwnerGithubResult,
  cli = "den",
): string | null {
  if (r.state === "recorded")
    return `GitHub owner: @${r.login} (from gh; web.owner_github in config/local/user.yml). Connect your GitHub account from any browser to sign in.`;
  if (r.state === "none") return ghNotSignedInHint(cli);
  return null;
}

export function ghNotSignedInHint(cli = "den"): string {
  return (
    "GitHub owner: not known, because gh isn't signed in here. " +
    `Run \`gh auth login\`, then \`${cli} web restart\`; or set web.owner_github: <your GitHub login> in config/local/user.yml. ` +
    "Then you can connect your GitHub account from any browser."
  );
}

export interface PublicNameDeps {
  api: string;
  fake?: boolean;
  fetch?: typeof fetch;
  timeoutMs?: number;
  retryDelayMs?: number;
  readOwner?: () => WebOwner | null;
  setOwnerName?: (login: string, name: string) => void;
  onSkip?: (why: string) => void;
  env?: NodeJS.ProcessEnv;
}

const RETRY_CODES = new Set(["ECONNREFUSED", "ECONNRESET", "EAI_AGAIN"]);

function causeOf(err: unknown): { code?: string; message?: string } {
  const c = (err as { cause?: unknown } | null)?.cause as
    | { code?: unknown; message?: unknown }
    | undefined;
  if (!c || typeof c !== "object") return {};
  return {
    code: typeof c.code === "string" ? c.code.slice(0, 40) : undefined,
    message:
      typeof c.message === "string" ? c.message.slice(0, 120) : undefined,
  };
}

export async function ownerNameFromGithub(
  deps: PublicNameDeps,
): Promise<string | null> {
  const skip = (why: string): null => {
    deps.onSkip?.(why);
    return null;
  };
  const timeoutMs = deps.timeoutMs ?? 10_000;
  try {
    const env = deps.env ?? process.env;
    if ((env.JEST_WORKER_ID || env.CI || env.DEN_TEST_SENTINEL) && !deps.fake)
      return skip("a test or CI run asks only a fake GitHub");
    const owner = (deps.readOwner ?? (() => readWebOwner()))();
    if (!owner || owner.name) return null;
    const ask = () =>
      (deps.fetch ?? fetch)(
        `${deps.api}/users/${encodeURIComponent(owner.login)}`,
        {
          headers: {
            accept: "application/vnd.github+json",
            "x-github-api-version": "2022-11-28",
          },
          signal: AbortSignal.timeout(timeoutMs),
        },
      );
    const r = await ask().catch(async (err: unknown) => {
      const { code } = causeOf(err);
      if (!code || !RETRY_CODES.has(code)) throw err;
      await new Promise((ok) => setTimeout(ok, deps.retryDelayMs ?? 1000));
      return ask();
    });
    if (!r.ok) return skip(`GitHub answered ${r.status}`);
    const j = (await r.json()) as {
      id?: unknown;
      login?: unknown;
      name?: unknown;
    };
    const name = githubDisplayName(j.name);
    if (!name) return skip("GitHub's profile has no name");
    if (owner.owner !== `github:${String(j.id)}`)
      return skip("GitHub answered for someone else");
    try {
      (deps.setOwnerName ?? ((l, n) => void setWebOwnerName(l, n)))(
        owner.login,
        name,
      );
    } catch (err) {
      return skip(
        `the name couldn't be saved: ${String((err as Error)?.message ?? err).slice(0, 120)}`,
      );
    }
    return name;
  } catch (err) {
    const e = err as Error;
    if (e?.name === "TimeoutError")
      return skip(`GitHub didn't answer within ${timeoutMs / 1000} s`);
    const { code, message } = causeOf(err);
    const why = [code, message].filter(Boolean).join(": ");
    return skip(
      `GitHub didn't answer: ${String(e?.message ?? err).slice(0, 120)}${why ? ` (${why})` : ""}`,
    );
  }
}
