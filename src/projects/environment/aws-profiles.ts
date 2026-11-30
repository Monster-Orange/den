
import * as fs from "fs";
import * as path from "path";
import type { Environment } from "../../shared/types/index.js";
import { getDistRoot } from "../../shared/paths.js";

const PROFILES_FILE = path.resolve(
  getDistRoot(),
  "config",
  "local",
  "aws-profiles.json",
);

let cache: Partial<Record<Environment, string>> | null = null;

export function loadAwsProfiles(): Partial<Record<Environment, string>> {
  if (cache) return cache;
  if (!fs.existsSync(PROFILES_FILE)) return (cache = {});
  try {
    cache = JSON.parse(fs.readFileSync(PROFILES_FILE, "utf-8"));
    return cache!;
  } catch {
    return (cache = {});
  }
}

export function awsProfileEnv(env: Environment): Record<string, string> {
  const profile = loadAwsProfiles()[env];
  return profile ? { AWS_PROFILE: profile } : {};
}

export function clearAwsProfileCache(): void {
  cache = null;
}
