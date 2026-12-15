import { AsyncLocalStorage } from "async_hooks";
import { spawn } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { rememberSecretValues } from "../../secrets/secret-values.js";
import { LOGIN_SHELL_ENV } from "../agents/runtime-search.js";
import {
  DEFAULT_ENV_HOLD,
  holdOutcome,
  type EnvHoldSettings,
} from "../agents/env-hold.js";
import { writeFileAtomic } from "../atomic-write.js";
import {
  readAgentsConfig,
  readUserConfig,
  type UserConfig,
} from "../den-config.js";

export type LoginEnvCode =
  | "login_env_loaded"
  | "login_env_off"
  | "login_env_no_shell"
  | "login_env_timeout"
  | "login_env_failed";

export interface LoginEnvStatus {
  code: LoginEnvCode;
  shell?: string;
}

export interface LoginEnvOptions {
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  stateDir?: string;
}

const STATUS_FILE = "login-env.json";
const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_BYTES = 1024 * 1024;
const BEGIN = "__DEN_ENV_BEGIN__";
const END = "__DEN_ENV_END__";
const NEVER =
  /^(DEN_.*|PWD|OLDPWD|SHLVL|_|TERM|TERM_SESSION_ID|TMUX|TMUX_PANE)$/;

const asked = new AsyncLocalStorage<() => boolean>();

export const asPerson = <T>(fn: () => T): T => asked.run(() => true, fn);

export const asFiltered = <T>(fn: () => T): T => asked.run(() => false, fn);

export const asRequest = <T>(isPerson: () => boolean, fn: () => T): T =>
  asked.run(isPerson, fn);

export const personAsked = (): boolean => asked.getStore()?.() === true;

let loaded: Record<string, string> | null = null;
let pending: Promise<LoginEnvStatus> | null = null;
let offWith: LoginEnvOptions | null = null;
let inServer = false;

function userConfig(): UserConfig {
  try {
    return readUserConfig() ?? {};
  } catch {
    return {};
  }
}

export function loginEnvSkip(user: UserConfig = userConfig()): string[] {
  const v = user.services?.login_env_skip;
  return Array.isArray(v) ? v.filter((n) => typeof n === "string") : [];
}

function quietly(fn: () => unknown): void {
  try {
    fn();
  } catch {
    return;
  }
}

const isOff = (user: UserConfig): boolean => user.services?.login_env === false;

function readShell(
  shell: string,
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
): Promise<Record<string, string> | "timeout" | "failed"> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(
        shell,
        ["-ilc", `printf ${BEGIN}; /usr/bin/env -0; printf ${END}`],
        { env, detached: true, stdio: ["ignore", "pipe", "ignore"] },
      );
    } catch {
      resolve("failed");
      return;
    }
    const finish = (v: Record<string, string> | "timeout" | "failed") => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      quietly(() => process.kill(-child.pid!, "SIGKILL"));
      child.stdout?.destroy();
      resolve(v);
    };
    const timer = setTimeout(() => finish("timeout"), timeoutMs);
    timer.unref?.();
    const parse = (): Record<string, string> | null => {
      const out = Buffer.concat(chunks).toString("utf-8");
      const from = out.indexOf(BEGIN);
      const to = out.lastIndexOf(END);
      if (from < 0 || to < from) return null;
      const found: Record<string, string> = {};
      for (const pair of out.slice(from + BEGIN.length, to).split("\0")) {
        const eq = pair.indexOf("=");
        if (eq > 0) found[pair.slice(0, eq)] = pair.slice(eq + 1);
      }
      return found;
    };
    child.stdout?.on("data", (d: Buffer) => {
      chunks.push(d);
      size += d.length;
      if (size > MAX_BYTES) return finish("failed");
      const found = parse();
      if (found) finish(found);
    });
    child.on("error", () => finish("failed"));
    child.on("close", () => finish(parse() ?? "failed"));
  });
}

async function load(o: LoginEnvOptions): Promise<LoginEnvStatus> {
  if (isOff(userConfig())) {
    loaded = null;
    offWith = o;
    return { code: "login_env_off" };
  }
  const env = o.env ?? process.env;
  const shell = (
    env[LOGIN_SHELL_ENV] ??
    process.env[LOGIN_SHELL_ENV] ??
    env.SHELL ??
    ""
  ).trim();
  if (shell === "off") {
    loaded = null;
    return { code: "login_env_off" };
  }
  if (!path.isAbsolute(shell)) {
    loaded = null;
    return { code: "login_env_no_shell" };
  }
  const found = await readShell(shell, env, o.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  if (typeof found === "string") {
    loaded = null;
    return {
      code: found === "timeout" ? "login_env_timeout" : "login_env_failed",
      shell,
    };
  }
  loaded = found;
  const { held } = holdOutcome(Object.keys(found), [...DEFAULT_ENV_HOLD], []);
  rememberSecretValues(held.map((n) => found[n]));
  return { code: "login_env_loaded", shell };
}

export function loadLoginEnv(o: LoginEnvOptions = {}): Promise<LoginEnvStatus> {
  inServer = true;
  const run = load(o).then((status) => {
    const dir = o.stateDir;
    if (dir)
      quietly(() =>
        writeFileAtomic(
          path.join(dir, STATUS_FILE),
          JSON.stringify(status) + "\n",
        ),
      );
    return status;
  });
  pending = run;
  return run;
}

export const loginEnvTurnedOff = (): boolean => isOff(userConfig());

function readIfTurnedOn(user: UserConfig): void {
  if (!offWith || isOff(user)) return;
  const o = offWith;
  offWith = null;
  void loadLoginEnv(o);
}

export async function loginEnvReady(): Promise<void> {
  await pending;
  readIfTurnedOn(userConfig());
  await pending;
}

function heldNames(names: string[]): Set<string> {
  let s: EnvHoldSettings | undefined;
  try {
    s = readAgentsConfig().envHold;
  } catch {
    s = undefined;
  }
  const hold = s?.holdSet && s.hold.length > 0 ? s.hold : DEFAULT_ENV_HOLD;
  const { held } = holdOutcome(
    names,
    [...hold, "OP_SERVICE_ACCOUNT_TOKEN"],
    s?.allowAll ?? [],
  );
  return new Set(held);
}

function scopedEnv(
  base: NodeJS.ProcessEnv = process.env,
  o: { person?: boolean } = {},
): NodeJS.ProcessEnv {
  const out = { ...base };
  if (o.person ?? personAsked()) return out;
  if (!inServer && asked.getStore() === undefined) return out;
  for (const k of heldNames(Object.keys(out))) delete out[k];
  return out;
}

export function commandEnv(
  base: NodeJS.ProcessEnv = process.env,
  o: { person?: boolean } = {},
): NodeJS.ProcessEnv {
  const user = userConfig();
  readIfTurnedOn(user);
  const own = scopedEnv(base, o);
  if (!loaded || isOff(user)) return own;
  const skip = new Set(loginEnvSkip(user));
  const held =
    (o.person ?? personAsked())
      ? new Set<string>()
      : heldNames(Object.keys(loaded));
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(loaded))
    if (!NEVER.test(k) && !skip.has(k) && !held.has(k)) out[k] = v;
  const theirs = out.PATH;
  Object.assign(out, own);
  if (theirs)
    out.PATH = [
      ...new Set(
        [theirs, own.PATH ?? ""]
          .join(path.delimiter)
          .split(path.delimiter)
          .filter(Boolean),
      ),
    ].join(path.delimiter);
  return out;
}

export function readLoginEnvStatus(stateDir: string): LoginEnvStatus | null {
  try {
    return JSON.parse(
      fs.readFileSync(path.join(stateDir, STATUS_FILE), "utf-8"),
    ) as LoginEnvStatus;
  } catch {
    return null;
  }
}

export function forgetLoginEnv(): void {
  loaded = null;
  pending = null;
  offWith = null;
  inServer = false;
}
