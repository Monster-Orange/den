import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";
import { product } from "../../shared/product.js";

export interface DistributionSettings {
  file: string;
  brand: string | null;
  theme: string | null;
  github_org: string | null;
  orgs: Record<string, string>;
  web_port: number | null;
  environments: string[] | null;
  domain: string | null;
}

export function userWebPort(user: Record<string, unknown>): number | null {
  const p = (user.web as { port?: unknown } | undefined)?.port;
  return typeof p === "number" && Number.isInteger(p) ? p : null;
}

const str = (v: unknown): string | null =>
  typeof v === "string" && v.trim() ? v.trim() : null;

export function distributionSettings(root: string): DistributionSettings {
  const file = product().configFile;
  let raw: Record<string, unknown> = {};
  try {
    raw =
      (yaml.parse(fs.readFileSync(path.join(root, file), "utf-8")) as Record<
        string,
        unknown
      > | null) ?? {};
  } catch {
    /* empty */
  }
  const brand = (raw.brand ?? {}) as Record<string, unknown>;
  const orgs: Record<string, string> = {};
  if (raw.orgs && typeof raw.orgs === "object" && !Array.isArray(raw.orgs))
    for (const [id, v] of Object.entries(raw.orgs as Record<string, unknown>))
      orgs[id] = str((v as { label?: unknown } | null)?.label) ?? id;
  const port = (raw.web as { port?: unknown } | undefined)?.port;
  const envs = Array.isArray(raw.environments)
    ? raw.environments.filter((e): e is string => typeof e === "string")
    : null;
  return {
    file,
    brand: str(brand.name),
    theme: str(brand.theme),
    github_org: str(raw.github_org),
    orgs,
    web_port: typeof port === "number" && Number.isInteger(port) ? port : null,
    environments: envs,
    domain: str((raw.edge as { domain?: unknown } | undefined)?.domain),
  };
}
