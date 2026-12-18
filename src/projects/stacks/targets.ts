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
  extends?: unknown;
  reset?: true;
}

function resetServices(doc: yaml.Document): Set<string> {
  const out = new Set<string>();
  const services = doc.get("services");
  if (!yaml.isMap(services)) return out;
  for (const pair of services.items) {
    const tagged = (node: unknown): boolean =>
      yaml.isNode(node) && node.tag === "!reset";
    if (tagged(pair.value)) out.add(String(pair.key));
  }
  return out;
}

function includedFiles(doc: yaml.Document, dir: string): string[] {
  const list = (doc.toJS() as { include?: unknown } | null)?.include;
  if (!Array.isArray(list)) return [];
  const paths: string[] = [];
  for (const entry of list) {
    const p =
      typeof entry === "object" && entry !== null
        ? (entry as { path?: unknown }).path
        : entry;
    for (const one of Array.isArray(p) ? p : [p]) {
      if (typeof one === "string") paths.push(path.resolve(dir, one));
    }
  }
  return paths;
}

function readDeclared(
  file: string,
  found: Map<string, DeclaredService>,
  seen: Set<string>,
): void {
  if (seen.has(file)) return;
  seen.add(file);
  try {
    const doc = yaml.parseDocument(fs.readFileSync(file, "utf-8"), {
      merge: true,
    });
    if (doc.errors.length) return;
    for (const inc of includedFiles(doc, path.dirname(file))) {
      readDeclared(inc, found, seen);
    }
    const reset = resetServices(doc);
    const parsed = doc.toJS() as {
      services?: Record<string, DeclaredService | null>;
    } | null;
    for (const [n, def] of Object.entries(parsed?.services ?? {})) {
      const before = found.get(n);
      const deploy = { ...before?.deploy, ...def?.deploy };
      found.set(n, {
        ...before,
        ...def,
        deploy,
        ...(reset.has(n) ? { reset: true as const } : {}),
      });
    }
  } catch {
    return;
  }
}

function declaredServices(s: StackConfig): Map<string, DeclaredService> {
  const found = new Map<string, DeclaredService>();
  for (const file of s.files) {
    readDeclared(
      path.join(stackRepoPath(s), s.dir ?? "", file),
      found,
      new Set(),
    );
  }
  return found;
}

function real(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

export function hidesServices(
  d: { repoPath: string },
  stacks: readonly StackConfig[],
): boolean {
  const repo = real(d.repoPath);
  return stacks
    .filter((s) => real(stackRepoPath(s)) === repo)
    .some((s) =>
      s.files.some((file) => {
        try {
          const doc = yaml.parseDocument(
            fs.readFileSync(path.join(repo, s.dir ?? "", file), "utf-8"),
          );
          return doc.errors.length > 0 || doc.has("include");
        } catch {
          return true;
        }
      }),
    );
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
  const off = (d: DeclaredService): boolean =>
    d.reset === true ||
    !enabled(d.profiles) ||
    d.scale === 0 ||
    d.deploy?.replicas === 0;
  const sure = (n: unknown): boolean =>
    n === undefined || (typeof n === "number" && n > 0);
  return [...declaredServices(s)]
    .filter(
      ([name, d]) =>
        !off(d) &&
        (name === s.entrypoint ||
          (d.extends === undefined &&
            sure(d.scale) &&
            sure(d.deploy?.replicas))),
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
