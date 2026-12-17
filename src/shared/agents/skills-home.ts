import * as fs from "fs";
import * as path from "path";

export interface SkillsHomeInput {
  home: string;
  personDir: string;
  packDirs: readonly string[];
}

function lstatOf(p: string): fs.Stats | undefined {
  try {
    return fs.lstatSync(p);
  } catch {
    return undefined;
  }
}

function isDir(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function linkTo(target: string, at: string): void {
  const st = lstatOf(at);
  if (st) {
    if (!st.isSymbolicLink()) return;
    if (fs.readlinkSync(at) === target) return;
    fs.unlinkSync(at);
  }
  fs.symlinkSync(target, at);
}

function dropDanglingLinks(dir: string): void {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (lstatOf(p)?.isSymbolicLink() && !fs.existsSync(p)) fs.unlinkSync(p);
  }
}

function skillFolders(dir: string): [string, string][] {
  if (!isDir(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => isDir(path.join(dir, name)))
    .map((name) => [name, path.join(dir, name)]);
}

export function buildSkillsHome(i: SkillsHomeInput): string | undefined {
  if (!isDir(i.personDir)) return undefined;
  if (path.resolve(i.personDir) === path.resolve(i.home)) return undefined;
  fs.mkdirSync(i.home, { recursive: true, mode: 0o700 });
  for (const name of fs.readdirSync(i.personDir))
    if (name !== "skills")
      linkTo(path.join(i.personDir, name), path.join(i.home, name));
  dropDanglingLinks(i.home);
  const skills = path.join(i.home, "skills");
  if (lstatOf(skills)?.isSymbolicLink()) fs.unlinkSync(skills);
  fs.mkdirSync(skills, { recursive: true });
  for (const name of fs.readdirSync(skills)) {
    const p = path.join(skills, name);
    if (lstatOf(p)?.isSymbolicLink()) fs.unlinkSync(p);
  }
  const want = new Map<string, string>();
  for (const dir of i.packDirs)
    for (const [name, p] of skillFolders(dir))
      if (!want.has(name)) want.set(name, p);
  for (const [name, p] of skillFolders(path.join(i.personDir, "skills")))
    want.set(name, p);
  for (const [name, target] of want) linkTo(target, path.join(skills, name));
  return i.home;
}

export function removeSkillsHome(home: string): void {
  const st = lstatOf(home);
  if (!st) return;
  if (st.isDirectory()) {
    for (const name of fs.readdirSync(home))
      removeSkillsHome(path.join(home, name));
    fs.rmdirSync(home);
    return;
  }
  fs.unlinkSync(home);
}
