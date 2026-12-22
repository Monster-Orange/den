import * as os from "os";
import * as path from "path";
import { sandboxHidesPath } from "../shared/agents/sandbox.js";
import type { RefusedAction } from "./findings.js";

function shortPath(p: string, root: string | undefined): string {
  for (const [base, as] of [
    [root, ""],
    [os.homedir(), "~/"],
  ] as const)
    if (base && p.startsWith(base + path.sep))
      return as + p.slice(base.length + 1);
  return p;
}

export function markHidden(
  refused: readonly RefusedAction[],
  stateDir: string,
  root?: string,
): RefusedAction[] {
  return refused.map((r) =>
    r.paths
      ? {
          ...r,
          paths: r.paths.map((x) => {
            const p = typeof x === "string" ? x : x.path;
            const hidden = path.isAbsolute(p) && sandboxHidesPath(p, stateDir);
            const short = shortPath(p, root);
            return hidden
              ? { path: short, hidden: true as const }
              : { path: short };
          }),
        }
      : r,
  );
}
