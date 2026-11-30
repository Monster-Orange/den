import * as os from "os";
import * as path from "path";
import { readEdgeConfig, readUnmanagedEdge } from "./config.js";
import { caDir } from "./tls.js";
import type { EdgeConfig } from "./types.js";

export function edgeKeyDirsOf(cfg: EdgeConfig): string[] {
  const dirs = [cfg.stateDir];
  if (cfg.defaultStateDir) dirs.push(cfg.defaultStateDir);
  dirs.push(caDir(cfg));
  const all = dirs.map((d) => path.resolve(d));
  return [...new Set(all)].filter(
    (d, _, xs) => !xs.some((o) => o !== d && d.startsWith(o + path.sep)),
  );
}

export const EDGE_SECRET_PARTS = [
  "ca",
  "certs",
  "dynamic",
  "stacks",
  "den-edge-proof",
  "access",
  "edge-access.log",
  "proof-rotated.json",
] as const;

export function narrowEdgeDirs(dirs: string[], own: string[]): string[] {
  return dirs.flatMap((d) =>
    own.some((o) => o === d || o.startsWith(d + path.sep))
      ? EDGE_SECRET_PARTS.map((p) => path.join(d, p))
      : [d],
  );
}

export function edgeKeyDirs(root: string): string[] {
  let cfg: EdgeConfig;
  try {
    cfg = readEdgeConfig(root);
  } catch (e) {
    if (/has no `edge:` block/.test((e as Error).message)) return [];
    const share =
      process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share");
    const anyOrg = path.join(share, "*", "edge");
    let other: string | undefined;
    try {
      other = readUnmanagedEdge(root)?.stateDir;
    } catch {
      other = undefined;
    }
    return other && other !== anyOrg ? [other, anyOrg] : [anyOrg];
  }
  return edgeKeyDirsOf(cfg);
}
