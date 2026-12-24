import * as fs from "fs";
import * as path from "path";
import { readManifest } from "../manifest/read-manifest.js";
import { getStateDir } from "../../shared/paths.js";
import { manifestStackName } from "../stacks/config.js";
import { isPrimary } from "../stacks/manifest-commands.js";
import { ownerId } from "../stacks/render.js";
import { resolveStackWorkspaces } from "../stacks/status.js";

export interface ContainerLook {
  names: string[];
  dirs: string[];
}

function real(dir: string): string {
  try {
    return fs.realpathSync(dir);
  } catch {
    return path.resolve(dir);
  }
}

function ranFromRepo(dir: string, repoPath: string): boolean {
  if (!path.isAbsolute(dir) || !fs.existsSync(dir)) return false;
  let at = real(repoPath);
  const rel = path.relative(at, real(dir));
  if (rel === "") return true;
  if (rel.startsWith("..") || path.isAbsolute(rel)) return false;
  for (const part of rel.split(path.sep)) {
    at = path.join(at, part);
    if (fs.existsSync(path.join(at, ".git"))) return false;
  }
  return true;
}

function ownStack(
  repoName: string,
  repoPath: string,
  project: string | null | undefined,
): string | null {
  const manifest = readManifest(repoPath);
  if (!manifest) return null;
  try {
    const { stackWorkspace } = resolveStackWorkspaces(project);
    const stack = manifestStackName(manifest, repoName);
    return ownerId(getStateDir(), stack, stackWorkspace);
  } catch {
    return null;
  }
}

export function pickComposeContainer(
  rows: readonly string[],
  repoName: string,
  repoPath: string,
  subsystem: string,
  project?: string | null,
): string | null {
  const own = ownStack(repoName, repoPath, project);
  const mine = rows
    .map((line) => line.split("\t"))
    .map(([name = "", dir = "", service = "", oneoff = "", owner = ""]) => ({
      name: name.trim(),
      dir,
      service,
      oneoff: oneoff.trim(),
      owner: owner.trim(),
    }))
    .filter((r) => r.name && r.oneoff !== "True")
    .filter((r) => !r.owner || r.owner === own)
    .filter((r) => ranFromRepo(r.dir, repoPath));
  if (!mine.length) return null;
  const manifest = readManifest(repoPath);
  const primary =
    subsystem === repoName || (!!manifest && isPrimary(manifest, subsystem));
  const rules: ((r: (typeof mine)[number]) => boolean)[] = [
    (r) => r.service === subsystem,
    (r) => r.name === subsystem || r.name === `${repoName}-${subsystem}`,
    (r) => primary && r.name === repoName,
  ];
  for (const rule of rules) {
    const hits = mine.filter(rule);
    if (hits.length === 1) return hits[0].name;
  }
  return null;
}

export function containerLook(
  repoName: string,
  repoPath: string | undefined,
  subsystem: string,
): ContainerLook {
  return {
    names: [...new Set([subsystem, `${repoName}-${subsystem}`, repoName])],
    dirs: repoPath ? [repoPath] : [],
  };
}

export function containerMissLine(
  repoName: string,
  at: { repoPath?: string } | null | undefined,
  subsystem: string,
): string {
  const { names, dirs } = containerLook(repoName, at?.repoPath, subsystem);
  const where = dirs.length ? dirs.join(", ") : "(no folder known)";
  return `── container log unavailable — watching startup log (no running container matched ${names.join(", ")}; looked at compose containers run from ${where}) ──`;
}
