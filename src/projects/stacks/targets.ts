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

export function composeServiceNames(s: StackConfig): string[] {
  const names = new Set<string>();
  for (const file of s.files) {
    try {
      const parsed = yaml.parse(
        fs.readFileSync(
          path.join(stackRepoPath(s), s.dir ?? "", file),
          "utf-8",
        ),
        { merge: true },
      ) as { services?: Record<string, unknown> } | null;
      for (const n of Object.keys(parsed?.services ?? {})) names.add(n);
    } catch {
      continue;
    }
  }
  return [...names];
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
