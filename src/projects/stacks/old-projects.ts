import { getDistRoot } from "../../shared/paths.js";
import { readStacks } from "./config.js";
import { noteListed, ownNames, readEntries } from "./seen-together.js";

export interface Listed {
  slugs: Set<string>;
  namespaces: Set<string>;
  projects: Set<string>;
  stacks: Set<string>;
  holders: Map<string, Set<string>[]>;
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
