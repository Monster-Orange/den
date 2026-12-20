import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import { getStateDir } from "../../shared/paths.js";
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
  const names = [...new Set([...gone, ...kept])];
  for (const f of files) {
    const stem = f.slice(0, -".json".length);
    const owner = names
      .filter((n) => stem.endsWith(`-${n}`))
      .sort((a, b) => b.length - a.length)[0];
    if (!owner || !gone.includes(owner) || kept.includes(owner)) continue;
    retire(path.join(dir, f));
  }
}
