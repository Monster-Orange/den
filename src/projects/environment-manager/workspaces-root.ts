import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";
import { writeFileAtomic } from "../../shared/atomic-write.js";

const OWNER = ".den-owner.json";

function real(p: string): string {
  try {
    return fs.realpathSync(p) || path.resolve(p);
  } catch {
    return path.resolve(p);
  }
}

function subdirs(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
  } catch {
    return [];
  }
}

function sharedIsMine(shared: string, me: string, ownNames: string[]): boolean {
  const owner = ownerOf(shared);
  if (owner === me) return true;
  if (owner && isLiveCheckout(owner)) return false;
  const present = subdirs(shared);
  if (present.some((n) => namedByAnotherInstall(shared, me, n))) return false;
  return present.length === 0 || ownNames.some((n) => present.includes(n));
}

function namedByAnotherInstall(
  shared: string,
  me: string,
  name: string,
): boolean {
  const parent = path.dirname(shared);
  return subdirs(parent).some((d) => {
    const root = path.join(parent, d);
    return (
      real(root) !== me &&
      isLiveCheckout(root) &&
      ownWorkspaceNames(root).includes(name)
    );
  });
}

function ownerOf(dir: string): string | null {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(dir, OWNER), "utf-8")) as {
      distRoot?: unknown;
    };
    return typeof raw.distRoot === "string" && path.isAbsolute(raw.distRoot)
      ? raw.distRoot
      : null;
  } catch {
    return null;
  }
}

function isLiveCheckout(root: string): boolean {
  try {
    return fs.statSync(path.join(root, "config")).isDirectory();
  } catch {
    return false;
  }
}

const tagOf = (me: string): string =>
  createHash("sha256").update(me).digest("hex").slice(0, 8);

export function workspacesRootFor(
  distRoot: string,
  dirName: string,
  ownNames: string[] = [],
): string {
  const me = real(distRoot);
  const parent = path.dirname(path.resolve(distRoot));
  const shared = path.join(parent, dirName);
  if (sharedIsMine(shared, me, ownNames)) return shared;
  return path.join(parent, `${dirName}-${tagOf(me)}`);
}

function writeOwner(dir: string, me: string): void {
  fs.mkdirSync(dir, { recursive: true });
  writeFileAtomic(
    path.join(dir, OWNER),
    JSON.stringify({ distRoot: me }) + "\n",
  );
}

function onlyWorkspaceFiles(dir: string): boolean {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .every((e) => e.isFile() && e.name.endsWith(".code-workspace"));
}

function copyWorkspaceFiles(from: string, to: string): void {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    if (!e.isFile() || !e.name.endsWith(".code-workspace")) continue;
    const dest = path.join(to, e.name);
    if (!fs.existsSync(dest)) fs.copyFileSync(path.join(from, e.name), dest);
  }
}

export function claimWorkspacesRoot(
  distRoot: string,
  dirName: string,
  ownNames: string[],
): { dir: string; leftBehind: string[] } {
  const me = real(distRoot);
  const dir = workspacesRootFor(distRoot, dirName, ownNames);
  const shared = path.join(path.dirname(path.resolve(distRoot)), dirName);
  const leftBehind: string[] = [];
  const needed = dir === shared || ownNames.length > 0 || fs.existsSync(dir);
  if (needed && ownerOf(dir) !== me) writeOwner(dir, me);
  if (dir === shared) return { dir, leftBehind };
  for (const name of ownNames) {
    const old = path.join(shared, name);
    let st: fs.Stats;
    try {
      st = fs.lstatSync(old);
    } catch {
      continue;
    }
    if (!st.isDirectory()) continue;
    copyWorkspaceFiles(old, path.join(dir, name));
    if (!onlyWorkspaceFiles(old)) leftBehind.push(old);
  }
  return { dir, leftBehind };
}

function isSymlink(p: string): boolean {
  try {
    return fs.lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}

export function assertOwnWorkspaceDir(target: string, distRoot: string): void {
  const me = real(distRoot);
  const abs = path.resolve(target);
  const parent = path.dirname(abs);
  const link = isSymlink(abs);
  const mineByName =
    path.basename(parent).endsWith(`-${tagOf(me)}`) &&
    path.dirname(parent) === path.dirname(path.resolve(distRoot));
  const owner = ownerOf(parent);
  if (
    link ||
    (!owner && !mineByName) ||
    real(path.dirname(real(abs))) !== real(parent)
  )
    throw new Error(
      `${abs} is outside this install's projects folder; not deleting it`,
    );
  if (
    !mineByName &&
    (owner !== me || namedByAnotherInstall(parent, me, path.basename(abs)))
  )
    throw new Error(
      `${abs} belongs to another install (${owner}); this install didn't create it, so it isn't deleted`,
    );
}

function ownWorkspaceNames(root: string): string[] {
  try {
    const file = path.join(root, "config", "local", "workspaces.yml");
    const raw = yaml.parse(fs.readFileSync(file, "utf-8")) as {
      workspaces?: Record<string, unknown>;
    } | null;
    return Object.keys(raw?.workspaces ?? {});
  } catch {
    return [];
  }
}

export function ownWorkspacesRoot(root: string, dirName: string): string {
  try {
    return workspacesRootFor(root, dirName, ownWorkspaceNames(root));
  } catch {
    return path.join(root, "..", dirName);
  }
}

export function claimOwnRoot(
  root: string,
  dirName: string,
): { dir: string; leftBehind: string[] } {
  return claimWorkspacesRoot(root, dirName, ownWorkspaceNames(root));
}
