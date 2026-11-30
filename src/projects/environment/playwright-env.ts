import { readFileSync } from "fs";
import { resolve } from "path";
import type { Environment, EnvironmentConfig } from "../../shared/types/index.js";
import { getDistRoot } from "../../shared/paths.js";

export type Role = "admin" | "user" | "beta";

export function resolveEnv(defaultEnv: Environment = "local"): Environment {
  const fromEnv = process.env.E2E_ENVIRONMENT;
  return (fromEnv && fromEnv.length > 0 ? fromEnv : defaultEnv) as Environment;
}

export function resolveAuthPath(
  role: Role,
  env: Environment,
  repoRoot: string,
): string {
  return resolve(repoRoot, `playwright/.auth/${role}-${env}.json`);
}

export function resolveBrowserBaseUrl(env: Environment): string {
  const configPath = resolve(getDistRoot(), `config/environments/${env}.json`);
  let raw: string;
  try {
    raw = readFileSync(configPath, "utf-8");
  } catch (error) {
    throw new Error(
      `[playwright-env] Cannot read environment config for "${env}" at ${configPath}: ${(error as Error).message}`,
    );
  }
  let cfg: EnvironmentConfig;
  try {
    cfg = JSON.parse(raw) as EnvironmentConfig;
  } catch (error) {
    throw new Error(
      `[playwright-env] Invalid JSON in ${configPath}: ${(error as Error).message}`,
    );
  }
  if (!cfg.baseUrls || !cfg.baseUrls.web) {
    throw new Error(
      `[playwright-env] Env config ${configPath} is missing baseUrls.web`,
    );
  }
  return cfg.baseUrls.web;
}
