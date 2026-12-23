import * as os from "os";
import * as path from "path";
import { grantFor, readGrantRefused } from "../agents/read-grants.js";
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
    x.hidden ||
    (path.isAbsolute(x.path) &&
      (sandboxHidesPath(x.path, stateDir) ||
        readGrantRefused(x.path, { stateDir })))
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

export interface ReadOffer {
  path: string;
  shown: string;
  file?: true;
  for: string[];
}

export function offerReads(
  refused: readonly (Refused & { label: string; n?: number })[],
  stateDir: string,
  root?: string,
  granted: readonly { path: string }[] = [],
): ReadOffer[] {
  const offers = new Map<string, ReadOffer>();
  for (const x of refused.filter((r) => r.label === "Read")) {
    for (const p of x.paths ?? []) {
      const at = typeof p === "string" ? p : p.path;
      if (!path.isAbsolute(at) || sandboxHidesPath(at, stateDir)) continue;
      const g = grantFor(at, { stateDir });
      if (!g || granted.some((h) => h.path === g.path)) continue;
      const one = offers.get(g.path) ?? {
        ...g,
        shown: homeShort(g.path),
        for: [],
      };
      one.for.push(
        within(at, root) ? at.slice(root!.length + 1) : homeShort(at),
      );
      offers.set(g.path, one);
    }
  }
  return [...offers.values()];
}
