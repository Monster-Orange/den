
import * as fs from "fs";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import * as path from "path";
import * as yaml from "yaml";
import { getDistRoot } from "../../shared/paths.js";
import { getReposRoot } from "../../shared/den-config.js";
import { REPO_SECRETS_FILE } from "../../secrets/credential-paths.js";

import { product } from "../../shared/product.js";
const PLACEHOLDER_RE = /^(replace-me|<[^>]*>)$/;

const EXAMPLE_FILE = ".stack-secrets.example.yml";
const SECRETS_FILE = REPO_SECRETS_FILE;

export interface SecretsCheckResult {
  ok: boolean;
  secretsPath: string;
  examplePath: string;
  fileMissing: boolean;
  missingKeys: string[];
  placeholderKeys: string[];
}

function parseFlatYaml(file: string): Record<string, unknown> | null {
  try {
    const parsed = yaml.parse(fs.readFileSync(file, "utf-8")) as unknown;
    if (parsed == null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function checkRepoSecrets(repoPath: string): SecretsCheckResult | null {
  const examplePath = path.join(repoPath, EXAMPLE_FILE);
  const secretsPath = path.join(repoPath, SECRETS_FILE);
  if (!fs.existsSync(examplePath)) return null;

  const declared = parseFlatYaml(examplePath);
  if (!declared) return null;
  const keys = Object.keys(declared);
  if (keys.length === 0) return null;

  if (!fs.existsSync(secretsPath)) {
    return {
      ok: false,
      secretsPath,
      examplePath,
      fileMissing: true,
      missingKeys: keys,
      placeholderKeys: [],
    };
  }

  const actual = parseFlatYaml(secretsPath) ?? {};
  const missingKeys: string[] = [];
  const placeholderKeys: string[] = [];
  for (const key of keys) {
    if (!(key in actual)) {
      missingKeys.push(key);
      continue;
    }
    const value = actual[key];
    const text = value == null ? "" : String(value).trim();
    if (text === "" || PLACEHOLDER_RE.test(text)) placeholderKeys.push(key);
  }

  return {
    ok: missingKeys.length === 0 && placeholderKeys.length === 0,
    secretsPath,
    examplePath,
    fileMissing: false,
    missingKeys,
    placeholderKeys,
  };
}

function otherCheckouts(repoName: string, excludePath: string): string[] {
  const out: string[] = [];
  const managedRoot = path.join(
    getDistRoot(),
    `${product().servicesDir}`,
    repoName,
  );
  try {
    for (const entry of fs.readdirSync(managedRoot, { withFileTypes: true })) {
      if (entry.isDirectory()) out.push(path.join(managedRoot, entry.name));
    }
  } catch {
    /* empty */
  }
  out.push(path.join(getReposRoot(), repoName));
  const exclude = path.resolve(excludePath);
  return out.filter((p) => path.resolve(p) !== exclude);
}

export interface SecretsSeedResult {
  filled: string[];
  donorPath: string;
}

export function seedSecretsFromSibling(
  repoName: string,
  repoPath: string,
): SecretsSeedResult | null {
  const check = checkRepoSecrets(repoPath);
  if (!check || check.ok) return null;

  const wanted = new Set([...check.missingKeys, ...check.placeholderKeys]);
  for (const donorPath of otherCheckouts(repoName, repoPath)) {
    const donorFile = path.join(donorPath, SECRETS_FILE);
    if (!fs.existsSync(donorFile)) continue;
    const donor = parseFlatYaml(donorFile);
    if (!donor) continue;

    const fill = new Map<string, string>();
    for (const key of wanted) {
      const raw = donor[key];
      const text = raw == null ? "" : String(raw).trim();
      if (text === "" || PLACEHOLDER_RE.test(text)) continue;
      fill.set(key, text);
    }
    if (fill.size === 0) continue;

    writeSecretValues(check.secretsPath, check.examplePath, fill);
    return { filled: [...fill.keys()].sort(), donorPath };
  }
  return null;
}

function writeSecretValues(
  secretsPath: string,
  examplePath: string,
  values: Map<string, string>,
): void {
  const source = fs.existsSync(secretsPath) ? secretsPath : examplePath;
  const lines = fs.readFileSync(source, "utf-8").split("\n");
  const remaining = new Map(values);

  const updated = lines.map((line) => {
    const m = /^(\s*)([A-Za-z_][A-Za-z0-9_]*)(\s*:\s*)(.*)$/.exec(line);
    if (!m) return line;
    const key = m[2];
    if (!remaining.has(key)) return line;
    const value = remaining.get(key)!;
    remaining.delete(key);
    return `${m[1]}${key}: ${quoteIfNeeded(value)}`;
  });

  for (const [key, value] of remaining) {
    updated.push(`${key}: ${quoteIfNeeded(value)}`);
  }

  writeFileAtomic(secretsPath, updated.join("\n"), { mode: 0o600 });
}

function quoteIfNeeded(value: string): string {
  if (!/[:#'"]|^\s|\s$/.test(value)) return value;
  return `"${value.replace(/"/g, '\\"')}"`;
}

export function describeSecretsCheck(
  repoName: string,
  result: SecretsCheckResult,
): string[] {
  const lines: string[] = [];
  const unset = [...result.missingKeys, ...result.placeholderKeys];
  lines.push(
    result.fileMissing
      ? `${repoName}: local secrets file has not been created yet`
      : `${repoName}: ${unset.length} local secret(s) still unset — ${unset.join(", ")}`,
  );
  lines.push(`  file:     ${result.secretsPath}`);
  lines.push(`  declared: ${result.examplePath}`);
  lines.push(
    `  Starting now would initialize containers with placeholder credentials.`,
  );
  lines.push(
    `  A database volume keeps the password it is FIRST created with, so this`,
  );
  lines.push(
    `  is not self-correcting — fill the values in, then run Sync again.`,
  );
  return lines;
}
