import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import { getStateDir } from "../../shared/paths.js";
import type { WorkspaceConfig } from "../../shared/types/index.js";
import { readWorkspacesFile } from "../environment-manager/workspaces.js";
import { readManifestStacks, readStacks } from "./config.js";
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

const keysOf = (read: () => Record<string, unknown>): string[] => {
  try {
    return Object.keys(read());
  } catch {
    return [];
  }
};

const stackNames = (slug: string): string[] => [
  ...keysOf(() => readStacks(undefined, { manifests: false })),
  ...keysOf(() => readManifestStacks(slug)),
];

export function retireChoicesAfter(slug: string): () => void {
  const { workspaces } = readWorkspacesFile();
  const stems = (k: string) =>
    stackNames(k).flatMap((s) =>
      namesOf(k, workspaces[k]).map((n) => `${s}-${n}`),
    );
  const gone = new Set(stems(slug));
  const kept = new Set(
    Object.keys(workspaces)
      .filter((k) => k !== slug)
      .flatMap(stems),
  );
  return () => {
    const dir = path.join(getStateDir(), "stack-volumes");
    if (!fs.existsSync(dir)) return;
    for (const f of fs.readdirSync(dir) ?? []) {
      const stem = f.slice(0, -".json".length);
      if (f.endsWith(".json") && gone.has(stem) && !kept.has(stem))
        retire(path.join(dir, f));
    }
  };
}
