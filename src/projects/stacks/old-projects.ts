import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";
import {
  checkStackNamespace,
  readBlueprintStackNamespaces,
  readDenConfig,
  readWorkspaceBlueprints,
} from "../../shared/den-config.js";
import { getDistRoot } from "../../shared/paths.js";
import { readCatalog } from "../environment-manager/catalog.js";
import {
  getWorkspaceByName,
  listWorkspaceServices,
} from "../environment-manager/workspaces.js";
import { loadManifest } from "../manifest/read-manifest.js";
import { readStacks } from "./config.js";
import { stackWorkspace } from "./render.js";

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
  unreadable?: (bad: { what: string; reason: string }) => void,
): Listed | null {
  const projectsFile = path.join(root, "config", "local", "workspaces.yml");
  let what = projectsFile;
  try {
    const file = yaml.parse(fs.readFileSync(projectsFile, "utf-8")) as {
      workspaces?: Record<string, { stack_namespace?: unknown }>;
    } | null;
    const entries = file?.workspaces;
    if (!entries || typeof entries !== "object" || Array.isArray(entries))
      throw new Error("it lists no projects");
    what = "the distribution's config";
    const config = readDenConfig();
    const blueprint = config ? readBlueprintStackNamespaces(config) : {};
    const listed: Listed = {
      slugs: new Set(Object.keys(entries)),
      namespaces: new Set(),
      projects: new Set(),
      stacks: new Set(),
      holders: new Map(),
    };
    for (const [slug, entry] of Object.entries(entries)) {
      what = `the stack config of project "${slug}"`;
      const own = [
        slug,
        stackWorkspace(slug),
        checkStackNamespace(slug, entry?.stack_namespace),
        blueprint[slug],
      ].filter((n): n is string => !!n);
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
  } catch (e) {
    unreadable?.({ what, reason: (e as Error).message });
    return null;
  }
}

function manifestsRead(slug: string): boolean {
  const ws = getWorkspaceByName(slug);
  if (!ws) return true;
  return listWorkspaceServices(ws.config, readCatalog(), ws.name).every(
    (svc) => !loadManifest(svc.repoPath).error,
  );
}

export function goneEverywhere(starters: string[], listed: Listed): boolean {
  try {
    const declared = readWorkspaceBlueprints().workspaces.map((w) => w.name);
    const known = (s: string) => listed.slugs.has(s) || declared.includes(s);
    if (!starters.length || starters.some(known)) return false;
    return [...listed.slugs].every(manifestsRead);
  } catch {
    return false;
  }
}
