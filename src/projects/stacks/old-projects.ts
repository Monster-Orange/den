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

export interface Listed {
  slugs: Set<string>;
  namespaces: Set<string>;
  projects: Set<string>;
  stacks: Set<string>;
}

export function listedProjects(
  root: string = getDistRoot(),
  env: NodeJS.ProcessEnv = process.env,
): Listed | null {
  try {
    const file = yaml.parse(
      fs.readFileSync(
        path.join(root, "config", "local", "workspaces.yml"),
        "utf-8",
      ),
    ) as { workspaces?: Record<string, { stack_namespace?: unknown }> } | null;
    const entries = file?.workspaces;
    if (!entries || typeof entries !== "object" || Array.isArray(entries))
      return null;
    const config = readDenConfig();
    const blueprint = config ? readBlueprintStackNamespaces(config) : {};
    const listed: Listed = {
      slugs: new Set(Object.keys(entries)),
      namespaces: new Set(),
      projects: new Set(),
      stacks: new Set(),
    };
    for (const [slug, entry] of Object.entries(entries)) {
      const names = [
        slug,
        stackWorkspace(slug),
        checkStackNamespace(slug, entry?.stack_namespace),
        blueprint[slug],
        env.DEN_STACK_WORKSPACE,
      ].filter((n): n is string => !!n);
      const stacks = Object.keys(readStacks(root, { workspace: slug }));
      for (const stack of stacks) listed.stacks.add(stack);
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
