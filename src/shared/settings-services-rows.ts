import type { UserConfig } from "./den-config.js";
import { loginEnvSkip } from "./process/login-env.js";

type Patch = { ok: true; apply: (() => void)[] } | { ok: false; error: string };

const KEYS = {
  restore_services_on_boot: "restore_on_boot",
  command_login_env: "login_env",
} as const;

function nameList(v: unknown): string[] | undefined {
  if (typeof v !== "string" && !Array.isArray(v)) return undefined;
  const names = (typeof v === "string" ? v.split(/[\s,]+/) : v).filter(
    (n) => n !== "",
  );
  return names.every(
    (n): n is string =>
      typeof n === "string" && /^[A-Za-z_][A-Za-z0-9_]*$/.test(n),
  )
    ? [...new Set(names)]
    : undefined;
}

function setService(
  user: Record<string, unknown>,
  key: string,
  value: boolean | string[] | null,
): void {
  const services = { ...(user.services as Record<string, unknown>) };
  if (value === null || (Array.isArray(value) && value.length === 0))
    delete services[key];
  else services[key] = value;
  if (Object.keys(services).length) user.services = services;
  else delete user.services;
}

export function patchServiceRows(
  user: Record<string, unknown>,
  body: Record<string, unknown>,
): Patch {
  const apply: (() => void)[] = [];
  for (const [field, key] of Object.entries(KEYS)) {
    const v = body[field];
    if (v === undefined) continue;
    if (v !== null && typeof v !== "boolean")
      return { ok: false, error: `${field} is true, false or null` };
    apply.push(() => setService(user, key, v));
  }
  const skip = body.command_login_env_skip;
  if (skip !== undefined) {
    const names = skip === null ? null : nameList(skip);
    if (names === undefined)
      return {
        ok: false,
        error: "command_login_env_skip is variable names, comma-separated",
      };
    apply.push(() => setService(user, "login_env_skip", names));
  }
  return { ok: true, apply };
}

export function loginEnvRowValues(user: UserConfig) {
  return {
    command_login_env: user.services?.login_env !== false,
    command_login_env_skip: loginEnvSkip(user).join(","),
  };
}
