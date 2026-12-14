import { getStateDir } from "../shared/paths.js";
import {
  loginEnvTurnedOff,
  readLoginEnvStatus,
  type LoginEnvStatus,
} from "../shared/process/login-env.js";
import type { OnboardCheck } from "./doctor-onboard.js";

export function loginEnvRow(
  stateDir: string = getStateDir(),
): { check: OnboardCheck; line: string } | null {
  const s: LoginEnvStatus | null = loginEnvTurnedOff()
    ? { code: "login_env_off" }
    : readLoginEnvStatus(stateDir);
  if (!s) return null;
  const ok = s.code === "login_env_loaded" || s.code === "login_env_off";
  const from = s.shell ? ` from ${s.shell}` : "";
  const detail =
    s.code === "login_env_loaded"
      ? `Commands get your login environment, read${from}`
      : s.code === "login_env_off"
        ? "Commands don't read your login environment (services.login_env is off, or DEN_LOGIN_SHELL=off)"
        : `Your login environment couldn't be read${from} (${s.code}): commands get Den's own`;
  return {
    check: {
      id: "login-env",
      status: ok ? "ok" : "warn",
      code: s.code,
      detail,
    },
    line: `  login env  ${ok ? "✓" : "⚠"}  ${detail}`,
  };
}

export function loginEnvRows(stateDir?: string) {
  const row = loginEnvRow(stateDir);
  return {
    checks: row ? [row.check] : [],
    lines: row ? [row.line] : [],
  };
}
