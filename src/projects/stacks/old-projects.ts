import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";
import {
  checkStackNamespace,
  readBlueprintStackNamespaces,
  readDenConfig,
} from "../../shared/den-config.js";
import { getDistRoot } from "../../shared/paths.js";
import { stackWorkspace } from "./render.js";

export function liveNamespaces(
  root: string = getDistRoot(),
  env: NodeJS.ProcessEnv = process.env,
): Set<string> | null {
  try {
    const file = yaml.parse(
      fs.readFileSync(
        path.join(root, "config", "local", "workspaces.yml"),
        "utf-8",
      ),
    ) as { workspaces?: Record<string, { stack_namespace?: unknown }> } | null;
    const projects = file?.workspaces;
    if (!projects || typeof projects !== "object" || Array.isArray(projects))
      return null;
    const config = readDenConfig();
    const blueprint = config ? readBlueprintStackNamespaces(config) : {};
    const live = new Set<string>();
    if (env.DEN_STACK_WORKSPACE) live.add(env.DEN_STACK_WORKSPACE);
    for (const [slug, entry] of Object.entries(projects)) {
      live.add(slug);
      live.add(stackWorkspace(slug));
      const own = checkStackNamespace(slug, entry?.stack_namespace);
      if (own) live.add(own);
      if (blueprint[slug]) live.add(blueprint[slug]);
    }
    return live;
  } catch {
    return null;
  }
}
