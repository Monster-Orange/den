import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { SESSION_SIGNING_DIR } from "./sandbox.js";

export interface AgentGitSettings {
  signingKey: string;
  allowedSigners?: string;
}

export interface AgentGitBlock {
  signingKey?: string;
  off?: true;
  name?: string;
  email?: string;
}

export const AGENT_GIT_NAME_DEFAULT = "Den agents";
export const AGENT_GIT_EMAIL_DEFAULT = "den-agents@noreply.den.invalid";

export interface AgentGitIdentity {
  name: string;
  email: string;
}

export function agentGitIdentity(
  git: AgentGitBlock | undefined,
): AgentGitIdentity {
  return {
    name: git?.name ?? AGENT_GIT_NAME_DEFAULT,
    email: git?.email ?? AGENT_GIT_EMAIL_DEFAULT,
  };
}

export function agentGitIdentityValue(
  key: "name" | "email",
  v: unknown,
): string | undefined {
  if (v === undefined || v === null) return undefined;
  const label = `agents.git.${key}`;
  if (typeof v !== "string" || !v.trim() || /[\r\n<>]/.test(v) || v.length > 200)
    throw new Error(
      `${label}: must be one line of text${key === "email" ? " (an email address)" : ""} (got ${JSON.stringify(v)})`,
    );
  const t = v.trim();
  if (key === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t))
    throw new Error(`${label}: must be an email address (got ${JSON.stringify(v)})`);
  return t;
}

export interface AgentSigning extends AgentGitSettings {
  source: "setting" | "default";
  made?: true;
}

export const AGENT_SIGNING_DIR = SESSION_SIGNING_DIR;
const KEY_FOLDER = "key";
const KEY_FILE = "id_ed25519";
const SIGNER = "den-agents@den.invalid";

export const AGENT_GIT_SETTING_KEYS = ["agents.git.name", "agents.git.email"];

export function patchAgentGitSetting(
  user: Record<string, unknown>,
  key: "name" | "email",
  v: unknown,
): { ok: true } | { ok: false; error: string } {
  let val: string | undefined;
  try {
    val = agentGitIdentityValue(key, v);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  const agents = { ...((user.agents as Record<string, unknown>) ?? {}) };
  const git = { ...((agents.git as Record<string, unknown>) ?? {}) };
  if (val) git[key] = val;
  else delete git[key];
  if (Object.keys(git).length) agents.git = git;
  else delete agents.git;
  if (Object.keys(agents).length) user.agents = agents;
  else delete user.agents;
  return { ok: true };
}

export function agentGitSettingsData(user: object): {
  agents_git_name: string | null;
  agents_git_email: string | null;
} {
  const git = (user as { agents?: { git?: Record<string, unknown> } }).agents
    ?.git;
  const text = (v: unknown) => (typeof v === "string" ? v : null);
  return {
    agents_git_name: text(git?.name),
    agents_git_email: text(git?.email),
  };
}

export function patchAgentGitBody(
  user: object,
  name: unknown,
  email: unknown,
): { ok: true } | { ok: false; error: string } {
  for (const [key, v] of [
    ["name", name],
    ["email", email],
  ] as const) {
    if (v === undefined) continue;
    const r = patchAgentGitSetting(user as Record<string, unknown>, key, v);
    if (!r.ok) return r;
  }
  return { ok: true };
}

export function mergeAgentGit(
  org: AgentGitBlock | undefined,
  mine: AgentGitBlock,
  signingOn = false,
): AgentGitBlock {
  const out: AgentGitBlock = { ...org, ...mine };
  if ((mine.signingKey || signingOn) && !mine.off) delete out.off;
  if (mine.off) delete out.signingKey;
  return out;
}

export function gitSigningBlock(
  raw: unknown,
  home: string = os.homedir(),
): AgentGitBlock | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "object" || Array.isArray(raw))
    throw new Error(
      `agents.git: must be a mapping with signing, signing_key, name or email (got ${JSON.stringify(raw)})`,
    );
  for (const k of Object.keys(raw))
    if (!["signing_key", "signing", "name", "email"].includes(k))
      throw new Error(
        `agents.git.${k}: unknown key (agents.git takes signing, signing_key, name and email)`,
      );
  const out: AgentGitBlock = {};
  const sw = (raw as { signing?: unknown }).signing;
  if (sw === "off" || sw === false) out.off = true;
  else if (!(sw === undefined || sw === null || sw === "on" || sw === true))
    throw new Error(
      `agents.git.signing: must be on or off (got ${JSON.stringify(sw)})`,
    );
  const key = (raw as { signing_key?: unknown }).signing_key;
  if (key !== undefined && key !== null) {
    if (typeof key !== "string" || !key.trim())
      throw new Error(
        `agents.git.signing_key: must be the path of an SSH private key (got ${JSON.stringify(key)})`,
      );
    const p = key.trim();
    const abs =
      p === "~" ? home : p.startsWith("~/") ? path.join(home, p.slice(2)) : p;
    if (!path.isAbsolute(abs))
      throw new Error(
        `agents.git.signing_key: must be an absolute path or start with ~/ (got ${JSON.stringify(key)})`,
      );
    out.signingKey = path.normalize(abs);
  }
  const name = agentGitIdentityValue("name", (raw as { name?: unknown }).name);
  if (name) out.name = name;
  const email = agentGitIdentityValue(
    "email",
    (raw as { email?: unknown }).email,
  );
  if (email) out.email = email;
  return out.off || out.signingKey || out.name || out.email ? out : undefined;
}

export function agentSigningKeyDir(stateDir: string): string {
  return path.join(stateDir, AGENT_SIGNING_DIR, KEY_FOLDER);
}

function keyIn(dir: string): AgentSigning {
  return {
    signingKey: path.join(dir, KEY_FILE),
    allowedSigners: path.join(dir, "allowed_signers"),
    source: "default",
  };
}

function complete(dir: string): boolean {
  const k = keyIn(dir);
  return [k.signingKey, `${k.signingKey}.pub`, k.allowedSigners!].every((f) =>
    fs.existsSync(f),
  );
}

export function existingAgentSigningKey(
  stateDir: string,
): AgentSigning | undefined {
  const dir = agentSigningKeyDir(stateDir);
  return complete(dir) ? keyIn(dir) : undefined;
}

export function agentKeyInForce(
  git: AgentGitBlock | undefined,
  stateDir: string,
): AgentSigning | undefined {
  if (git?.off) return undefined;
  if (git?.signingKey) return { signingKey: git.signingKey, source: "setting" };
  return existingAgentSigningKey(stateDir);
}

export interface EnsureKeyDeps {
  beforePlace?: () => void;
}

export function ensureAgentSigningKey(
  stateDir: string,
  d: EnsureKeyDeps = {},
): AgentSigning {
  const parent = path.join(stateDir, AGENT_SIGNING_DIR);
  const final = agentSigningKeyDir(stateDir);
  if (complete(final)) return keyIn(final);
  fs.mkdirSync(parent, { recursive: true, mode: 0o700 });
  if (fs.existsSync(final) && !complete(final))
    try {
      fs.renameSync(
        final,
        path.join(parent, `.incomplete-${Date.now()}-${process.pid}`),
      );
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
  const tmp = fs.mkdtempSync(path.join(parent, ".new-"));
  try {
    const key = path.join(tmp, KEY_FILE);
    const r = spawnSync(
      "ssh-keygen",
      ["-q", "-t", "ed25519", "-N", "", "-C", "den agents", "-f", key],
      {
        encoding: "utf8",
        timeout: 20_000,
        stdio: ["ignore", "ignore", "pipe"],
      },
    );
    if (r.error || r.status !== 0)
      throw new Error(
        `agents' signing key: ssh-keygen failed: ${(r.stderr || r.error?.message || `exit ${r.status}`).trim()}`,
      );
    const pub = fs.readFileSync(`${key}.pub`, "utf8").trim().split(/\s+/);
    fs.writeFileSync(
      path.join(tmp, "allowed_signers"),
      `${SIGNER} namespaces="git" ${pub[0]} ${pub[1] ?? ""}\n`,
      { mode: 0o644 },
    );
    d.beforePlace?.();
    try {
      fs.renameSync(tmp, final);
      return { ...keyIn(final), made: true };
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (!(code === "ENOTEMPTY" || code === "EEXIST") || !complete(final))
        throw e;
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return keyIn(final);
}

export function personSignsCommits(
  cwd: string,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const clean: NodeJS.ProcessEnv = { ...env };
  for (const k of Object.keys(clean))
    if (/^GIT_CONFIG_(COUNT|KEY_\d+|VALUE_\d+|PARAMETERS)$/.test(k))
      delete clean[k];
  const r = spawnSync(
    "git",
    ["config", "--type=bool", "--get", "commit.gpgsign"],
    {
      cwd: fs.existsSync(cwd) ? cwd : os.homedir(),
      env: clean,
      encoding: "utf8",
      timeout: 10_000,
    },
  );
  return r.status === 0 && r.stdout.trim() === "true";
}

export interface ResolveSigningInput {
  git: AgentGitBlock | undefined;
  stateDir: string;
  cwd: string;
  env?: NodeJS.ProcessEnv;
  ensure?: (stateDir: string) => AgentSigning | undefined;
}

export function resolveAgentSigning(
  i: ResolveSigningInput,
): AgentSigning | undefined {
  if (i.git?.off) return undefined;
  if (i.git?.signingKey)
    return { signingKey: i.git.signingKey, source: "setting" };
  if (!personSignsCommits(i.cwd, i.env)) return undefined;
  return (i.ensure ?? ensureAgentSigningKey)(i.stateDir);
}

export function agentGitEnv(
  git: AgentGitSettings | undefined,
  extra: readonly [string, string][] = [],
): Record<string, string> {
  if (!git && extra.length === 0) return {};
  const pairs: [string, string][] = git
    ? [
        ["gpg.format", "ssh"],
        ["user.signingkey", git.signingKey],
        ["commit.gpgsign", "true"],
      ]
    : [];
  if (git?.allowedSigners)
    pairs.push(["gpg.ssh.allowedSignersFile", git.allowedSigners]);
  pairs.push(...extra);
  const env: Record<string, string> = {
    GIT_CONFIG_COUNT: String(pairs.length),
  };
  pairs.forEach(([k, v], i) => {
    env[`GIT_CONFIG_KEY_${i}`] = k;
    env[`GIT_CONFIG_VALUE_${i}`] = v;
  });
  return env;
}

export function signingReadFiles(
  git: { signingKey?: string; off?: true } | undefined,
): string[] {
  if (!git?.signingKey || git.off) return [];
  return [git.signingKey, `${git.signingKey}.pub`];
}

export function signingKeyAddLine(git: AgentGitSettings): string {
  return `gh ssh-key add ${JSON.stringify(`${git.signingKey}.pub`)} --type signing --title "Den agents"`;
}

export interface SigningCheck {
  ok: boolean;
  detail: string;
}

export interface SigningCheckDeps {
  tmp?: string;
  env?: NodeJS.ProcessEnv;
  wrap?: (argv: string[]) => { argv: string[]; env: Record<string, string> };
}

export function checkAgentSigning(
  git: AgentGitSettings,
  d: SigningCheckDeps = {},
): SigningCheck {
  const pub = `${git.signingKey}.pub`;
  if (!fs.existsSync(git.signingKey))
    return { ok: false, detail: `no key at ${git.signingKey}` };
  if (!fs.existsSync(pub))
    return {
      ok: false,
      detail: `no public key at ${pub} (ssh-keygen -y -f <key> > <key>.pub makes it)`,
    };
  const dir = fs.mkdtempSync(path.join(d.tmp ?? os.tmpdir(), "den-signing-"));
  try {
    const allowed = path.join(dir, "allowed_signers");
    const pubLine = fs.readFileSync(pub, "utf8").trim().split(/\s+/);
    fs.writeFileSync(
      allowed,
      `den-agent@den.invalid namespaces="git" ${pubLine[0]} ${pubLine[1] ?? ""}\n`,
    );
    const base = d.env ?? process.env;
    const env: NodeJS.ProcessEnv = {
      PATH: base.PATH ?? "/usr/bin:/bin",
      HOME: dir,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_AUTHOR_NAME: "Den agent",
      GIT_AUTHOR_EMAIL: "den-agent@den.invalid",
      GIT_COMMITTER_NAME: "Den agent",
      GIT_COMMITTER_EMAIL: "den-agent@den.invalid",
      ...agentGitEnv(git),
    };
    const repo = path.join(dir, "repo");
    const run = (args: string[]) => {
      const w = d.wrap
        ? d.wrap(["git", ...args])
        : { argv: ["git", ...args], env: {} };
      return spawnSync(w.argv[0], w.argv.slice(1), {
        cwd: fs.existsSync(repo) ? repo : dir,
        env: { ...env, ...w.env },
        encoding: "utf8",
        timeout: 20_000,
      });
    };
    const steps: [string, string[]][] = [
      ["git init", ["init", "-q", repo]],
      [
        "a signed commit",
        ["commit", "-q", "--allow-empty", "-m", "Den: signing check"],
      ],
      [
        "git verify-commit",
        [
          "-c",
          `gpg.ssh.allowedSignersFile=${allowed}`,
          "verify-commit",
          "HEAD",
        ],
      ],
    ];
    for (const [what, args] of steps) {
      const r = run(args);
      if (r.error || r.status !== 0) {
        const why = (r.stderr || r.error?.message || "")
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(-1)[0];
        return {
          ok: false,
          detail: `${what} failed${why ? `: ${why}` : ""}`,
        };
      }
    }
    return {
      ok: true,
      detail: `commits sign with ${git.signingKey} and verify`,
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
