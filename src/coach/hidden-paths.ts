import * as os from "os";
import * as path from "path";
import { sandboxHidesPath } from "../shared/agents/sandbox.js";

const within = (p: string, base: string | undefined) =>
  !!base && p.startsWith(base + path.sep);

export const homeShort = (p: string): string =>
  within(p, os.homedir()) ? "~/" + p.slice(os.homedir().length + 1) : p;

type Path = { path: string; hidden?: true };
type Refused = { paths?: (string | Path)[] };

function mapPaths<T extends Refused>(
  refused: readonly T[],
  to: (p: Path) => Path,
): T[] {
  return refused.map((r) =>
    r.paths
      ? {
          ...r,
          paths: r.paths.map((x) =>
            to(typeof x === "string" ? { path: x } : x),
          ),
        }
      : r,
  );
}

export function flagHidden<T extends Refused>(
  refused: readonly T[],
  stateDir: string,
): T[] {
  return mapPaths(refused, (x) =>
    x.hidden || (path.isAbsolute(x.path) && sandboxHidesPath(x.path, stateDir))
      ? { path: x.path, hidden: true }
      : { path: x.path },
  );
}

export function markHidden<T extends Refused>(
  refused: readonly T[],
  stateDir: string,
  root?: string,
): T[] {
  return mapPaths(flagHidden(refused, stateDir), (x) => ({
    ...x,
    path: within(x.path, root)
      ? x.path.slice(root!.length + 1)
      : homeShort(x.path),
  }));
}
