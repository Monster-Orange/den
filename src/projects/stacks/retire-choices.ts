import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import * as yaml from "yaml";
import { getDistRoot, getStateDir } from "../../shared/paths.js";
import { product } from "../../shared/product.js";
import type { WorkspaceConfig } from "../../shared/types/index.js";
import { stackWorkspace } from "./render.js";

function retire(file: string): void {
  let saved: object;
  try {
    saved = JSON.parse(fs.readFileSync(file, "utf-8")) as object;
  } catch {
    return;
  }
  writeFileAtomic(file, JSON.stringify({ ...saved, retired: true }) + "\n");
}

function declaredStacks(): string[] {
  try {
    const file = yaml.parse(
      fs.readFileSync(path.join(getDistRoot(), product().configFile), "utf-8"),
    ) as { stacks?: Record<string, unknown> } | null;
    return Object.keys(file?.stacks ?? {});
  } catch {
    return [];
  }
}

const namesOf = (slug: string, config?: WorkspaceConfig) =>
  [slug, stackWorkspace(slug), config?.stack_namespace].filter(
    (n): n is string => !!n,
  );

export function retireChoices(
  slug: string,
  config: WorkspaceConfig | undefined,
  remaining: Record<string, WorkspaceConfig>,
): void {
  const gone = namesOf(slug, config);
  const kept = Object.entries(remaining).flatMap(([k, c]) => namesOf(k, c));
  const dir = path.join(getStateDir(), "stack-volumes");
  if (!fs.existsSync(dir)) return;
  const files = (fs.readdirSync(dir) ?? []).filter((f) => f.endsWith(".json"));
  const stacks = declaredStacks();
  const stems = (names: string[]) =>
    new Set(stacks.flatMap((s) => names.map((n) => `${s}-${n}`)));
  const goneStems = stems(gone);
  const keptStems = stems(kept);
  for (const f of files) {
    const stem = f.slice(0, -".json".length);
    if (!goneStems.has(stem) || keptStems.has(stem)) continue;
    retire(path.join(dir, f));
  }
}
