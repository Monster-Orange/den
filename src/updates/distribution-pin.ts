import * as fs from "fs";
import * as path from "path";
import semver from "semver";
import type { Ran } from "./den-update.js";

export type Run = (argv: string[], cwd: string) => Promise<Ran>;

export function pinOf(packageJson: string, name: string): string | null {
  try {
    const pin = (
      JSON.parse(packageJson) as { dependencies?: Record<string, string> }
    ).dependencies?.[name];
    if (!pin) return null;
    return semver.valid(pin) ?? semver.minVersion(pin)?.version ?? null;
  } catch {
    return null;
  }
}

export interface RemotePin {
  version: string;
  ref: string;
}

export async function readRemotePin(
  root: string,
  name: string,
  run: Run,
): Promise<RemotePin | null> {
  const git = (...a: string[]) => run(["git", ...a], root);
  const remote = await git("remote");
  const origin = remote.out.split("\n").find((l) => l.trim() === "origin");
  if (remote.code !== 0 || !origin) return null;
  if ((await git("fetch", "--quiet", "origin")).code !== 0) return null;
  let head = await git("symbolic-ref", "--short", "refs/remotes/origin/HEAD");
  if (head.code !== 0) {
    await git("remote", "set-head", "origin", "--auto");
    head = await git("symbolic-ref", "--short", "refs/remotes/origin/HEAD");
  }
  const ref = head.out.trim();
  if (head.code !== 0 || !ref) return null;
  const file = await git("show", `${ref}:package.json`);
  if (file.code !== 0) return null;
  const version = pinOf(file.out, name);
  return version ? { version, ref } : null;
}

export type PullResult =
  | { ok: true }
  | {
      ok: false;
      code: "dirty" | "diverged" | "branch" | "failed";
      why: string;
    };

export async function pullRemotePin(
  root: string,
  ref: string,
  run: Run,
): Promise<PullResult> {
  const git = (...a: string[]) => run(["git", ...a], root);
  const dirty = await git("status", "--porcelain", "--untracked-files=no");
  if (dirty.code !== 0)
    return { ok: false, code: "failed", why: dirty.out.trim().slice(-300) };
  if (dirty.out.trim())
    return {
      ok: false,
      code: "dirty",
      why: `the distribution's folder has changes that aren't committed (${dirty.out.trim().split("\n")[0].trim()}), so Den left it alone`,
    };
  const branch = (await git("rev-parse", "--abbrev-ref", "HEAD")).out.trim();
  const want = ref.replace(/^[^/]+\//, "");
  if (branch !== want)
    return {
      ok: false,
      code: "branch",
      why: `the distribution's folder is on the branch ${branch}, not ${want}, so Den left it alone`,
    };
  const ahead = await git("merge-base", "--is-ancestor", "HEAD", ref);
  if (ahead.code !== 0)
    return {
      ok: false,
      code: "diverged",
      why: `the distribution's folder has commits that ${ref} doesn't have, so Den left it alone`,
    };
  const merged = await git("merge", "--ff-only", "--quiet", ref);
  return merged.code === 0
    ? { ok: true }
    : { ok: false, code: "failed", why: merged.out.trim().slice(-300) };
}

export async function remoteVersion(
  root: string,
  name: string,
  run: Run,
): Promise<string | null> {
  return (await readRemotePin(root, name, run))?.version ?? null;
}

export async function syncPin(
  root: string,
  name: string,
  run: Run,
): Promise<string | null> {
  const r = await readRemotePin(root, name, run);
  if (!r) return null;
  const local = localPin(root, name);
  if (local && !semver.gt(r.version, local)) return null;
  const pulled = await pullRemotePin(root, r.ref, run);
  return pulled.ok
    ? null
    : `Den didn't update to the distribution's version ${r.version}: ${pulled.why}`;
}

export function localPin(root: string, name: string): string | null {
  try {
    return pinOf(
      fs.readFileSync(path.join(root, "package.json"), "utf8"),
      name,
    );
  } catch {
    return null;
  }
}
