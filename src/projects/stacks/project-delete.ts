import * as fs from "fs";
import * as path from "path";
import { takeoverTarget, type StackContext } from "./runtime.js";
import { loadStackContext } from "./status.js";
import { downOldProject } from "./takeover.js";

function contextOf(slug: string): StackContext | null {
  try {
    const ctx = loadStackContext(slug);
    return ctx.namespaceSource === "env" ? null : ctx;
  } catch {
    return null;
  }
}

export function stackCleanup(
  slug: string,
  log: (line: string) => void = console.log,
): () => void {
  const ctx = contextOf(slug);
  return () => {
    if (!ctx) return;
    for (const s of Object.values(ctx.stacks)) {
      const project = `${s.name}-${ctx.workspace}`;
      if (!fs.existsSync(path.join(ctx.edge.stateDir, "stacks", project)))
        continue;
      try {
        downOldProject(takeoverTarget(ctx, s), ctx.workspace, log);
      } catch (e) {
        log(`  ${project} was left running: ${(e as Error).message}`);
      }
    }
  };
}
