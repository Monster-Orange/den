import { spawnSync } from "child_process";
import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import { parse as parseYaml } from "yaml";
import { PROFILE_FILE } from "../../shared/profile.js";
import { THEME_FILE, themeFiles } from "../theme/contract.js";
import {
  PLUGIN_FILE,
  PLUGIN_ID,
  themeDirIn,
  type PluginValidation,
} from "./manifest.js";

export const LOCK_FILE = "plugins.lock.json";
export const PLUGINS_DIR = "plugins";

export interface PluginSource {
  repo: string;
  subpath: string;
  ref: string;
}

export function parsePluginSource(spec: string): PluginSource {
  const at = spec.lastIndexOf("@");
  if (at <= 0 || (spec.startsWith("git@") && at < spec.indexOf(":")))
    throw new Error(
      `${spec}: name an exact ref (a tag or a commit): <repo>[/<subpath>]@<ref>`,
    );
  const where = spec.slice(0, at);
  const ref = spec.slice(at + 1);
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$/.test(ref) || ref.includes(".."))
    throw new Error(`${spec}: "${ref}" is not a usable git ref`);
  const sub = where.indexOf("//", where.indexOf("://") + 3);
  if (/^(https?:\/\/|ssh:\/\/|file:\/\/|git@)/.test(where)) {
    const repo = sub === -1 ? where : where.slice(0, sub);
    return {
      repo,
      subpath: sub === -1 ? "" : cleanSubpath(where.slice(sub + 2)),
      ref,
    };
  }
  const parts = where.split("/").filter(Boolean);
  if (parts.length < 3 || !parts[0].includes("."))
    throw new Error(
      `${spec}: expected <host>/<owner>/<repo>[/<subpath>]@<ref>, or a git URL`,
    );
  const [host, owner, name, ...rest] = parts;
  return {
    repo: `https://${host}/${owner}/${name.replace(/\.git$/, "")}.git`,
    subpath: cleanSubpath(rest.join("/")),
    ref,
  };
}

function cleanSubpath(p: string): string {
  const s = p.replace(/^\/+|\/+$/g, "");
  if (s.split("/").some((x) => x === ".." || x === "."))
    throw new Error(`plugin subpath "${p}" may not contain . or ..`);
  return s;
}

export function sourceString(src: PluginSource): string {
  return src.subpath ? `${src.repo}//${src.subpath}` : src.repo;
}

export const FILE_SOURCE_HINT =
  "for your own plugin, put it in plugins/<id>/ as a local plugin; to try a published one before tagging, push a branch and use --track";

export function hostOwner(
  repo: string,
): { host: string; owner: string } | null {
  const m =
    /^(?:https?|ssh):\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/([^/]+)\//.exec(repo) ??
    /^[^@\s]+@([^:]+):\/?([^/]+)\//.exec(repo);
  return m ? { host: m[1].toLowerCase(), owner: m[2] } : null;
}

export function readPluginsAllow(distRoot: string): string[] | null {
  const file = path.join(distRoot, PROFILE_FILE);
  if (!fs.existsSync(file)) return null;
  const doc = parseYaml(fs.readFileSync(file, "utf-8")) as {
    plugins?: { allow?: unknown };
  } | null;
  const allow = doc?.plugins?.allow;
  if (allow === undefined || allow === null) return null;
  if (
    !Array.isArray(allow) ||
    allow.some((a) => typeof a !== "string" || !/^[^/\s]+(\/[^/\s]+)?$/.test(a))
  )
    throw new Error(
      `${PROFILE_FILE}: plugins.allow must be a list of <host>/<owner> (or <host>) strings`,
    );
  return (allow as string[]).map((a) => a.trim());
}

export function sourceAllowed(repo: string, allow: string[] | null): boolean {
  if (!allow) return true;
  const ho = hostOwner(repo);
  if (!ho) return false;
  return allow.some((a) => {
    const [host, owner] = a.split("/");
    return (
      host.toLowerCase() === ho.host &&
      (owner === undefined || owner.toLowerCase() === ho.owner.toLowerCase())
    );
  });
}

export interface LockEntry {
  id: string;
  name: string;
  version: string;
  source: string;
  ref: string;
  commit: string;
  sha256: string;
  kinds: string[];
  approved_capabilities: string[];
  tracking?: boolean;
}

export type GitRunner = (args: string[], cwd?: string) => string;

export const defaultGit: GitRunner = (args, cwd) => {
  const r = spawnSync("git", args, {
    cwd,
    encoding: "utf-8",
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  if (r.status !== 0)
    throw new Error(`git ${args[0]} failed: ${(r.stderr || r.stdout).trim()}`);
  return r.stdout.trim();
};

export function refKind(
  git: GitRunner,
  src: PluginSource,
): "commit" | "tag" | "branch" | "none" {
  if (/^[0-9a-f]{40}$/.test(src.ref)) return "commit";
  const out = git([
    "ls-remote",
    "--tags",
    "--heads",
    src.repo,
    `refs/tags/${src.ref}`,
    `refs/heads/${src.ref}`,
  ]);
  if (out.includes(`refs/tags/${src.ref}`)) return "tag";
  if (out.includes(`refs/heads/${src.ref}`)) return "branch";
  return "none";
}

export function readLock(distRoot: string): Record<string, LockEntry> {
  const file = path.join(distRoot, LOCK_FILE);
  if (!fs.existsSync(file)) return {};
  const raw = JSON.parse(fs.readFileSync(file, "utf-8")) as {
    plugins?: Record<string, LockEntry>;
  };
  return raw.plugins ?? {};
}

export function writeLock(
  distRoot: string,
  plugins: Record<string, LockEntry>,
): void {
  const sorted = Object.fromEntries(
    Object.entries(plugins).sort(([a], [b]) => a.localeCompare(b)),
  );
  const file = path.join(distRoot, LOCK_FILE);
  writeFileAtomic(file, `${JSON.stringify({ plugins: sorted }, null, 2)}\n`);
}

export function pluginDirFor(distRoot: string, id: string): string {
  if (!PLUGIN_ID.test(id)) throw new Error(`"${id}" is not a plugin id`);
  return path.join(distRoot, PLUGINS_DIR, id);
}

export function pluginDirNames(distRoot: string): string[] {
  const root = path.join(distRoot, PLUGINS_DIR);
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith("."))
    .map((e) => e.name)
    .sort();
}

export function pluginSymlinkNames(distRoot: string): string[] {
  const root = path.join(distRoot, PLUGINS_DIR);
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isSymbolicLink() && !e.name.startsWith("."))
    .map((e) => e.name)
    .sort();
}

export function installedThemeIds(distRoot: string): string[] {
  return pluginDirNames(distRoot).filter(
    (id) =>
      PLUGIN_ID.test(id) &&
      themeDirIn(path.join(distRoot, PLUGINS_DIR, id)) !== null,
  );
}

function licenseFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (rel: string): void => {
    for (const e of fs.readdirSync(path.join(dir, rel), {
      withFileTypes: true,
    })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory() && !e.name.startsWith(".")) walk(r);
      else if (/^(LICEN[CS]E|OFL|COPYING)(\.(txt|md))?$/i.test(e.name))
        out.push(r);
    }
  };
  walk("");
  return out;
}

function allFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (rel: string): void => {
    for (const e of fs.readdirSync(path.join(dir, rel), {
      withFileTypes: true,
    })) {
      if (e.name.startsWith(".")) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(r);
      else if (e.isFile()) out.push(r);
    }
  };
  walk("");
  return out;
}

export function pluginContent(dir: string, v: PluginValidation): string[] {
  const p = v.plugin!;
  const files =
    p.implicit && p.theme
      ? [THEME_FILE, ...themeFiles(p.theme), ...licenseFiles(dir)]
      : [PLUGIN_FILE, ...allFiles(dir)];
  return files.filter((f, i, a) => a.indexOf(f) === i).sort();
}

export function hashFiles(dir: string, files: string[]): string {
  const h = createHash("sha256");
  for (const f of files) {
    h.update(`${f}\0`);
    h.update(fs.readFileSync(path.join(dir, f)));
    h.update("\0");
  }
  return h.digest("hex");
}

export function uncommittedFiles(dir: string): string[] | null {
  const r = spawnSync(
    "git",
    [
      "status",
      "--porcelain=v1",
      "--untracked-files=all",
      "--ignored=matching",
      "--",
      ".",
    ],
    { cwd: dir, encoding: "utf-8" },
  );
  if (r.status !== 0) return null;
  return r.stdout
    .split("\n")
    .filter((l) => l.length > 3)
    .map((l) => l.slice(3).replace(/^"|"$/g, ""));
}
