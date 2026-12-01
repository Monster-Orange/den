
import {
  ACTOR_TOKEN_ENV,
  ACTOR_TOKEN_FILE_ENV,
  isPersonCredentialEnv,
} from "../sign-in/actor-token.js";

export const DEFAULT_TERM = "xterm-256color";

export { AGENT_ACTOR_ENV } from "./env-names.js";

export const SESSION_BASE_ENV = [
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "SHELL",
  "TERM",
  "COLORTERM",
  "LANG",
  "TZ",
  "TMPDIR",
] as const;

export function inSessionBase(name: string): boolean {
  return (
    (SESSION_BASE_ENV as readonly string[]).includes(name) ||
    name.startsWith("LC_")
  );
}

export function matchesScrub(
  name: string,
  patterns: readonly string[],
): boolean {
  return patterns.some((p) =>
    p.endsWith("*") ? name.startsWith(p.slice(0, -1)) : name === p,
  );
}

export interface SessionEnvInput {
  caller: NodeJS.ProcessEnv;
  keep?: readonly string[];
  passthrough?: readonly string[];
  launch?: Record<string, string>;
  extra?: Record<string, string>;
  den?: Record<string, string>;
  scrub?: readonly string[];
  ownLaunch?: readonly string[];
  signIn?: Record<string, string>;
}

export function buildSessionEnv(i: SessionEnvInput): Record<string, string> {
  const named = new Set([...(i.keep ?? []), ...(i.passthrough ?? [])]);
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(i.caller))
    if (v !== undefined && (inSessionBase(k) || named.has(k))) env[k] = v;
  if (!env.TERM) env.TERM = DEFAULT_TERM;
  Object.assign(env, i.launch ?? {}, i.extra ?? {});
  delete env[ACTOR_TOKEN_ENV];
  delete env[ACTOR_TOKEN_FILE_ENV];
  Object.assign(env, i.den ?? {});
  const scrub = i.scrub ?? [];
  for (const [k, v] of Object.entries(env))
    if (matchesScrub(k, scrub) || isPersonCredentialEnv(k, v)) delete env[k];
  for (const k of i.ownLaunch ?? []) {
    const v = i.launch?.[k];
    if (v !== undefined && !isPersonCredentialEnv(k, v)) env[k] = v;
  }
  for (const [k, v] of Object.entries(i.signIn ?? {}))
    if (v && !isPersonCredentialEnv(k, v)) env[k] = v;
  return env;
}
