import { withCommandOp } from "../../secrets/command-op.js";
import { readDenConfig } from "../../shared/den-config.js";
import { resolveRepoPath } from "./derivation/derive-graph.js";
import { commandEnv, personAsked } from "../../shared/process/login-env.js";

export const DEFAULT_SERVICE_ENV: Record<string, string> = {};

export function expandServiceEnvTemplate(
  template: string,
  resolve: (repoName: string) => string | null = resolveRepoPath,
): string | null {
  const tokens = [...template.matchAll(/\{repo:([^}]+)\}/g)];
  let out = template;
  for (const match of tokens) {
    const repoPath = resolve(match[1]);
    if (!repoPath) return null;
    out = out.split(match[0]).join(repoPath);
  }
  return out;
}

export function serviceEnvProviderRepos(
  readConfig: () =>
    | { service_env?: Record<string, string> }
    | null
    | undefined = readDenConfig,
): Set<string> {
  const providers = new Set<string>();
  try {
    const templates: Record<string, string> = {
      ...DEFAULT_SERVICE_ENV,
      ...(readConfig()?.service_env ?? {}),
    };
    for (const template of Object.values(templates)) {
      if (!template) continue;
      for (const match of template.matchAll(/\{repo:([^}]+)\}/g)) {
        providers.add(match[1]);
      }
    }
  } catch {
    /* empty */
  }
  return providers;
}

export function buildServiceEnv(
  baseEnv: NodeJS.ProcessEnv = process.env,
  resolve: (repoName: string) => string | null = resolveRepoPath,
  readConfig: () =>
    | { service_env?: Record<string, string> }
    | null
    | undefined = readDenConfig,
): NodeJS.ProcessEnv {
  try {
    const templates: Record<string, string> = {
      ...DEFAULT_SERVICE_ENV,
      ...(readConfig()?.service_env ?? {}),
    };

    const out: NodeJS.ProcessEnv = {};
    for (const [key, template] of Object.entries(templates)) {
      const existing = baseEnv[key];
      if (existing != null && existing !== "") continue;
      if (!template) continue;
      const value = expandServiceEnvTemplate(template, resolve);
      if (value !== null) out[key] = value;
    }
    return out;
  } catch {
    return {};
  }
}

export function opCommandEnv(...parts: NodeJS.ProcessEnv[]): NodeJS.ProcessEnv {
  return withCommandOp(Object.assign({}, ...parts));
}

export function commandServiceEnv(own: NodeJS.ProcessEnv | undefined): {
  sharedEnv: NodeJS.ProcessEnv;
  env: NodeJS.ProcessEnv;
} {
  const base = commandEnv();
  const sharedEnv = buildServiceEnv(base);
  return { sharedEnv, env: opCommandEnv(base, sharedEnv, own ?? {}) };
}

export type Started = { startedBy?: "person" };

export const startedBy = (): Started =>
  personAsked() ? { startedBy: "person" } : {};
