import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";
import { getReposRoot } from "../../shared/den-config.js";
import { getDistRoot } from "../../shared/paths.js";
import { readStacks } from "./config.js";
import type { StackConfig } from "./types.js";

export interface StackRef {
  name: string;
  service?: string;
}

export interface StackTarget {
  stack: StackRef;
  config: StackConfig;
  repoPath: string;
}

export function stackRepoPath(s: StackConfig): string {
  return s.repoPath ?? path.join(getReposRoot(), s.repo);
}

interface DeclaredService {
  profiles?: unknown;
  scale?: unknown;
  deploy?: { replicas?: unknown };
}

function declaredServices(s: StackConfig): Map<string, DeclaredService> {
  const found = new Map<string, DeclaredService>();
  for (const file of s.files) {
    try {
      const parsed = yaml.parse(
        fs.readFileSync(
          path.join(stackRepoPath(s), s.dir ?? "", file),
          "utf-8",
        ),
        { merge: true },
      ) as { services?: Record<string, DeclaredService | null> } | null;
      for (const [n, def] of Object.entries(parsed?.services ?? {}))
        found.set(n, { ...found.get(n), ...def });
    } catch {
      continue;
    }
  }
  return found;
}

export function composeServiceNames(s: StackConfig): string[] {
  return [...declaredServices(s).keys()];
}

export function upServiceNames(s: StackConfig): string[] {
  const enabled = (profiles: unknown): boolean =>
    !Array.isArray(profiles) ||
    !profiles.length ||
    s.profiles.includes("*") ||
    profiles.some((p) => s.profiles.includes(String(p)));
  return [...declaredServices(s)]
    .filter(
      ([, d]) =>
        enabled(d.profiles) && d.scale !== 0 && d.deploy?.replicas !== 0,
    )
    .map(([name]) => name);
}

export function stacksOf(workspace?: string): StackConfig[] {
  try {
    return Object.values(readStacks(getDistRoot(), { workspace }));
  } catch {
    return [];
  }
}

export function findStackTarget(
  address: string,
  workspace?: string,
): StackTarget | null {
  const [head, service, ...more] = address.split("/");
  if (!head || more.length) return null;
  const stacks = stacksOf(workspace);
  const s =
    stacks.find((x) => x.name === head) ?? stacks.find((x) => x.repo === head);
  if (!s) return null;
  const whole = service === undefined || service === head;
  if (!whole && !composeServiceNames(s).includes(service)) return null;
  return {
    stack: { name: s.name, ...(whole ? {} : { service }) },
    config: s,
    repoPath: stackRepoPath(s),
  };
}
