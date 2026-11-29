import * as fs from "fs";
import * as path from "path";
import {
  validateManifest,
  validateManifestLayers,
} from "../../shared/manifest/validate-manifest.js";
import {
  broadRootReason,
  gitTop,
  isWithin,
  readWithin,
  realRoots,
  rootRefusal,
  type BroadRootOptions,
} from "../../shared/manifest/contained-read.js";
import { product } from "../../shared/product.js";

export interface ValidatePathDeps extends BroadRootOptions {
  repoRoots: readonly string[];
  heldDir: string;
}

const UNREADABLE = "The manifest couldn't be read.";

function firstLine(m: string): string {
  return String(m).split("\n")[0].replace(/:\s*$/, "");
}

function usableRoots(deps: ValidatePathDeps): {
  written: string[];
  real: string[];
} {
  const written = deps.repoRoots.filter(
    (r) => !!r && rootRefusal(r, deps) === null,
  );
  return {
    written: written.map((r) => path.resolve(r)),
    real: realRoots(written),
  };
}

function inRepo(
  p: string,
  roots: { written: string[]; real: string[] },
): string | null {
  if (!path.isAbsolute(p) || p.length > 4096 || p.includes("\0")) return null;
  const asWritten = path.resolve(p);
  if (!roots.written.some((r) => isWithin(asWritten, r))) return null;
  let real: string;
  try {
    real = fs.realpathSync.native(p);
  } catch {
    return null;
  }
  return roots.real.some((r) => isWithin(real, r)) ? real : null;
}

export function validateAtPath(
  filePath: string,
  deps: ValidatePathDeps,
): { status: number; body: unknown } {
  const roots = usableRoots(deps);
  const real = inRepo(filePath, roots);
  if (!real)
    return {
      status: 403,
      body: {
        ok: false,
        code: "outside_repos",
        error:
          "Validate reads only a repo folder (or a file in one) of a project here.",
      },
    };
  const repoRoots = roots.real;
  const heldRoots = realRoots([deps.heldDir]);
  const gitRoots = [
    ...new Set(
      repoRoots
        .map((r) => gitTop(r, deps))
        .filter((t): t is string => !!t && broadRootReason(t, deps) === null),
    ),
  ];
  const plain = (r: ReturnType<typeof validateManifest>) => ({
    ...r,
    errors: r.errors.map((e) => ({ ...e, message: firstLine(e.message) })),
    warnings: r.warnings.map((w) => ({ ...w, message: firstLine(w.message) })),
  });
  try {
    const isDir = fs.statSync(real).isDirectory();
    if (isDir) {
      const layered = validateManifestLayers(real, {
        read: (file, layer) =>
          readWithin(file, layer === "repo" ? repoRoots : heldRoots),
        readFailure: UNREADABLE,
        gitRoots,
      });
      if (layered.layers.length > 0)
        return {
          status: 200,
          body: {
            valid: layered.valid,
            version: layered.layers[0].result.version,
            errors: layered.layers.flatMap((l) => plain(l.result).errors),
            warnings: layered.layers.flatMap((l) => plain(l.result).warnings),
            manifestLayers: layered.applied ?? [],
            layers: layered.layers.map((l) => ({
              ...l,
              result: plain(l.result),
            })),
          },
        };
    }
    const file = isDir ? path.join(real, `${product().manifestYml}`) : real;
    const content = readWithin(file, repoRoots);
    return { status: 200, body: plain(validateManifest(content)) };
  } catch {
    return {
      status: 200,
      body: {
        valid: false,
        version: 1,
        errors: [{ path: "", message: UNREADABLE }],
        warnings: [],
      },
    };
  }
}
