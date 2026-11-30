import * as fs from "fs";
import * as path from "path";
import { denied } from "../../shared/agents/file-deny.js";

export const MAX_PATHS = 64;
const MAX_PATH_LEN = 1024;

function realOrNull(p: string): string | null {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return null;
  }
}

const inside = (p: string, root: string) =>
  p === root || p.startsWith(root.endsWith(path.sep) ? root : root + path.sep);

const insideAnyCase = (p: string, root: string) =>
  inside(p.toLowerCase(), root.toLowerCase());

export interface PathFence {
  home: string;
  stateDir: string;
  uploads?: string;
  deny?: readonly string[];
}

const HOME_SECRETS = [
  ".ssh",
  ".gnupg",
  ".aws",
  ".azure",
  ".kube",
  ".docker",
  ".claude",
  ".claude.json",
  ".config",
  ".local/share",
  ".netrc",
  ".npmrc",
  ".pypirc",
  ".git-credentials",
  "Library/Keychains",
  "Library/Application Support",
];

function rootAllowed(root: string, f: PathFence): boolean {
  const home = realOrNull(f.home) ?? f.home;
  const state = realOrNull(f.stateDir) ?? f.stateDir;
  return (
    root !== path.parse(root).root &&
    !inside(home, root) &&
    !inside(state, root)
  );
}

function fenced(r: string, f: PathFence): boolean {
  const home = realOrNull(f.home) ?? f.home;
  const state = realOrNull(f.stateDir) ?? f.stateDir;
  const uploads = f.uploads ? (realOrNull(f.uploads) ?? f.uploads) : null;
  if (insideAnyCase(r, state)) return !(uploads && inside(r, uploads));
  if (insideAnyCase(r, home)) {
    const rel = path.relative(home.toLowerCase(), r.toLowerCase());
    if (!rel.includes(path.sep) && rel.startsWith(".")) return true;
    if (HOME_SECRETS.some((s) => insideAnyCase(r, path.join(home, s))))
      return true;
  }
  return false;
}

export function agentPathLinks(
  given: readonly string[],
  cwd: string,
  roots: readonly string[],
  fence?: PathFence,
): Record<string, string | null> {
  const real = roots
    .map((r) => realOrNull(r))
    .filter((r): r is string => r !== null)
    .filter((r) => !fence || rootAllowed(r, fence));
  const base = realOrNull(cwd) ?? path.resolve(cwd);
  const out: Record<string, string | null> = {};
  for (const p of given) {
    if (Object.hasOwn(out, p)) continue;
    out[p] = null;
    if (!p || p.length > MAX_PATH_LEN || p.includes("\0")) continue;
    const abs = path.resolve(base, p);
    const r = realOrNull(abs);
    if (!r) continue;
    const within = real.filter((root) => inside(r, root));
    if (!within.length || (fence && fenced(r, fence))) continue;
    if (
      fence?.deny?.length &&
      within.some((root) =>
        denied(path.relative(root, r).split(path.sep).join("/"), fence.deny!),
      )
    )
      continue;
    out[p] = r;
  }
  return out;
}

export function agentFile(
  given: string,
  cwd: string,
  roots: readonly string[],
  fence?: PathFence,
): string | null {
  const abs = agentPathLinks([given], cwd, roots, fence)[given];
  if (!abs) return null;
  try {
    return fs.statSync(abs).isFile() ? abs : null;
  } catch {
    return null;
  }
}

export function attachmentHeader(file: string): string {
  const name = path.basename(file);
  const plain = name.replace(/[^\x20-\x7e]|["\\]/g, "_");
  return `attachment; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
