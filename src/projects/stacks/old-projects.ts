import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";
import {
  checkStackNamespace,
  readBlueprintStackNamespaces,
  readDenConfig,
} from "../../shared/den-config.js";
import { getDistRoot } from "../../shared/paths.js";
import { readStacks } from "./config.js";
import { stackWorkspace } from "./render.js";
import { noteListed } from "./seen-together.js";

export interface Listed {
  slugs: Set<string>;
  namespaces: Set<string>;
  projects: Set<string>;
  stacks: Set<string>;
  holders: Map<string, Set<string>[]>;
}

type Entries = Record<string, { stack_namespace?: unknown }>;

function readEntries(root: string): Entries | null {
  const file = yaml.parse(
    fs.readFileSync(
      path.join(root, "config", "local", "workspaces.yml"),
      "utf-8",
    ),
  ) as { workspaces?: Entries } | null;
  const entries = file?.workspaces;
  return entries && typeof entries === "object" && !Array.isArray(entries)
    ? entries
    : null;
}

function ownNames(entries: Entries) {
  const config = readDenConfig();
  const blueprint = config ? readBlueprintStackNamespaces(config) : {};
  return Object.entries(entries).map(([slug, entry]) => ({
    slug,
    own: [
      slug,
      stackWorkspace(slug),
      checkStackNamespace(slug, entry?.stack_namespace),
      blueprint[slug],
    ].filter((n): n is string => !!n),
  }));
}

export function noteProjects(root: string = getDistRoot()): void {
  try {
    const entries = readEntries(root);
    if (entries) noteListed(ownNames(entries).map((p) => p.own));
  } catch {
    return;
  }
}

export function listedProjects(
  root: string = getDistRoot(),
  env: NodeJS.ProcessEnv = process.env,
): Listed | null {
  try {
    const entries = readEntries(root);
    if (!entries) return null;
    const listed: Listed = {
      slugs: new Set(Object.keys(entries)),
      namespaces: new Set(),
      projects: new Set(),
      stacks: new Set(),
      holders: new Map(),
    };
    const projects = ownNames(entries);
    noteListed(projects.map((p) => p.own));
    for (const { slug, own } of projects) {
      const names = env.DEN_STACK_WORKSPACE
        ? [...own, env.DEN_STACK_WORKSPACE]
        : own;
      const stacks = Object.keys(readStacks(root, { workspace: slug }));
      for (const stack of stacks) {
        listed.stacks.add(stack);
        const holders = listed.holders.get(stack) ?? [];
        listed.holders.set(stack, [...holders, new Set(own)]);
      }
      for (const ns of names) {
        listed.namespaces.add(ns);
        for (const stack of stacks) listed.projects.add(`${stack}-${ns}`);
      }
    }
    return listed;
  } catch {
    return null;
  }
}
