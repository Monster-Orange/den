import * as fs from "fs";
import * as os from "os";
import * as path from "path";

export class OutsideError extends Error {
  readonly code = "EOUTSIDE";
  constructor() {
    super("outside the folders Validate may read");
  }
}

function resolved(p: string): string {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return path.resolve(p);
  }
}

const DATA_VOLUME = "/System/Volumes/Data";

function comparable(p: string): string {
  let q = p;
  if (process.platform === "darwin") {
    if (q === DATA_VOLUME) q = "/";
    else if (q.startsWith(DATA_VOLUME + "/")) q = q.slice(DATA_VOLUME.length);
  }
  return process.platform === "darwin" || process.platform === "win32"
    ? q.toLowerCase()
    : q;
}

export function isWithin(x: string, root: string): boolean {
  if (x === root) return true;
  const rel = path.relative(root, x);
  return (
    !!rel &&
    rel !== ".." &&
    !rel.startsWith(".." + path.sep) &&
    !path.isAbsolute(rel)
  );
}

export function realRoots(roots: readonly string[]): string[] {
  return roots.flatMap((r) => {
    try {
      return [fs.realpathSync.native(r)];
    } catch {
      return [];
    }
  });
}

export function readWithin(
  file: string,
  roots: readonly string[],
  hooks: { afterCheck?: () => void } = {},
): string {
  const real = fs.realpathSync.native(file);
  if (!roots.some((r) => isWithin(real, r))) throw new OutsideError();
  hooks.afterCheck?.();
  const fd = fs.openSync(
    real,
    fs.constants.O_RDONLY |
      (fs.constants.O_NOFOLLOW ?? 0) |
      (fs.constants.O_NONBLOCK ?? 0),
  );
  try {
    const opened = fs.fstatSync(fd);
    if (!opened.isFile()) throw new OutsideError();
    let now: fs.Stats;
    let again: string;
    try {
      again = fs.realpathSync.native(real);
      now = fs.statSync(again);
    } catch {
      throw new OutsideError();
    }
    if (again !== real || now.dev !== opened.dev || now.ino !== opened.ino)
      throw new OutsideError();
    return fs.readFileSync(fd, "utf-8");
  } finally {
    fs.closeSync(fd);
  }
}

export interface BroadRootOptions {
  home?: string;
  stateDir?: string;
}

export function broadRootReason(
  root: string,
  opts: BroadRootOptions = {},
): string | null {
  if (!root || !path.isAbsolute(root)) return null;
  const r = comparable(resolved(root));
  if (path.parse(r).root === r) return "it is the whole disk";
  if (path.relative(path.parse(r).root, r).split(path.sep).length < 2)
    return "it is a top-level folder";
  const home = comparable(resolved(opts.home ?? os.homedir()));
  if (home && isWithin(home, r))
    return home === r ? "it is the home folder" : "it holds the home folder";
  if (opts.stateDir) {
    const state = comparable(resolved(opts.stateDir));
    if (isWithin(state, r)) return "it holds this install's state folder";
  }
  return null;
}

const GITDIR_LINE = /^gitdir:\s*(.+?)\s*$/m;

function isFileAt(p: string): boolean {
  try {
    return fs.lstatSync(p).isFile();
  } catch {
    return false;
  }
}

function isFolderAt(p: string): boolean {
  try {
    return fs.lstatSync(p).isDirectory();
  } catch {
    return false;
  }
}

function commonGitDir(gitDir: string): string | null {
  if (!isFileAt(path.join(gitDir, "HEAD"))) return null;
  if (isFolderAt(path.join(gitDir, "objects"))) return gitDir;
  const commondir = path.join(gitDir, "commondir");
  if (!isFileAt(commondir)) return null;
  try {
    const rel = readWithin(commondir, [gitDir]).trim();
    if (!rel) return null;
    const common = fs.realpathSync.native(path.resolve(gitDir, rel));
    return isFileAt(path.join(common, "HEAD")) &&
      isFolderAt(path.join(common, "objects"))
      ? common
      : null;
  } catch {
    return null;
  }
}

export function holdsGit(dir: string, opts: BroadRootOptions = {}): boolean {
  const dotGit = path.join(dir, ".git");
  let st: fs.Stats;
  try {
    st = fs.lstatSync(dotGit);
  } catch {
    return false;
  }
  if (st.isDirectory()) return true;
  if (!st.isFile()) return false;
  let common: string | null;
  try {
    const m = GITDIR_LINE.exec(readWithin(dotGit, [dir]));
    if (!m) return false;
    const target = fs.realpathSync.native(path.resolve(dir, m[1]));
    if (!fs.statSync(target).isDirectory()) return false;
    common = commonGitDir(target);
  } catch {
    return false;
  }
  if (!common) return false;
  const owner =
    path.basename(common) === ".git" ? path.dirname(common) : common;
  return (
    broadRootReason(common, opts) === null &&
    broadRootReason(owner, opts) === null
  );
}

export function gitTop(
  root: string,
  opts: BroadRootOptions = {},
): string | null {
  let dir: string;
  try {
    dir = fs.realpathSync.native(root);
  } catch {
    return null;
  }
  for (;;) {
    if (holdsGit(dir, opts)) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function rootRefusal(
  root: string,
  opts: BroadRootOptions = {},
): string | null {
  if (!root || !path.isAbsolute(root)) return "it is not an absolute path";
  return broadRootReason(root, opts);
}
