import * as fs from "fs";
import * as path from "path";
import {
  isWithin,
  readWithin,
} from "../../projects/manifest/contained-read.js";

export interface GitLookup {
  roots: readonly string[];
}

function readRegular(file: string): string {
  const fd = fs.openSync(
    file,
    fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0),
  );
  try {
    if (!fs.fstatSync(fd).isFile()) throw new Error("not a regular file");
    return fs.readFileSync(fd, "utf-8");
  } finally {
    fs.closeSync(fd);
  }
}

const GITDIR_LINE = /^gitdir:\s*(.+?)\s*$/m;

export function findGitDir(start: string, look?: GitLookup): string | null {
  if (look) return findGitDirWithin(start, look.roots);
  let dir = path.resolve(start);
  for (;;) {
    const dotGit = path.join(dir, ".git");
    try {
      const st = fs.statSync(dotGit);
      if (st.isDirectory()) return dotGit;
      if (st.isFile()) {
        const m = GITDIR_LINE.exec(readRegular(dotGit));
        if (m) return path.resolve(dir, m[1]);
      }
    } catch {
      /* empty */
    }
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function insideRoots(p: string, roots: readonly string[]): string | null {
  try {
    const real = fs.realpathSync.native(p);
    return roots.some((r) => isWithin(real, r)) ? real : null;
  } catch {
    return null;
  }
}

function findGitDirWithin(
  start: string,
  roots: readonly string[],
): string | null {
  let dir = insideRoots(start, roots);
  if (!dir) return null;
  const here = dir;
  const stop = roots
    .filter((r) => isWithin(here, r))
    .sort((a, b) => b.length - a.length)[0];
  for (;;) {
    const dotGit = path.join(dir, ".git");
    let st: fs.Stats | null = null;
    try {
      st = fs.lstatSync(dotGit);
    } catch {
      st = null;
    }
    if (st?.isDirectory()) return dotGit;
    if (st?.isFile()) {
      let text: string;
      try {
        text = readWithin(dotGit, [stop]);
      } catch {
        return null;
      }
      const m = GITDIR_LINE.exec(text);
      if (m) return insideRoots(path.resolve(dir, m[1]), roots);
    }
    if (dir === stop) return null;
    dir = path.dirname(dir);
  }
}

export function originUrlFromConfig(text: string): string | null {
  let inOrigin = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith(";")) continue;
    if (line.startsWith("[")) {
      inOrigin = /^\[\s*remote\s+"origin"\s*\]$/i.test(line);
      continue;
    }
    if (!inOrigin) continue;
    const m = /^url\s*=\s*(.*)$/i.exec(line);
    if (m) {
      const value = m[1].replace(/\s+[#;].*$/, "").trim();
      return value.replace(/^"(.*)"$/, "$1") || null;
    }
  }
  return null;
}

export function readOriginUrl(dir: string, look?: GitLookup): string | null {
  const gitDir = findGitDir(dir, look);
  if (!gitDir) return null;
  const read = (file: string) =>
    look ? readWithin(file, look.roots) : readRegular(file);
  let common = gitDir;
  let rel = "";
  try {
    rel = read(path.join(gitDir, "commondir")).trim();
  } catch {
    /* empty */
  }
  if (rel) {
    const at = path.resolve(gitDir, rel);
    const inside = look ? insideRoots(at, look.roots) : at;
    if (!inside) return null;
    common = inside;
  }
  try {
    return originUrlFromConfig(read(path.join(common, "config")));
  } catch {
    return null;
  }
}
