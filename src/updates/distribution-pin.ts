import * as fs from "fs";
import * as path from "path";
import semver from "semver";
import type { NotificationStore } from "../notifications/notifications.js";
import type { Ran } from "./den-update.js";
import type { RoleWhy } from "./maintainer.js";
import type { FollowMode } from "./update-check.js";

export type Run = (argv: string[], cwd: string) => Promise<Ran>;

export type RawRun = (
  argv: string[],
  cwd: string,
  env?: NodeJS.ProcessEnv,
  timeoutMs?: number,
) => Promise<Ran>;

export const GIT_QUIET_MS = 60_000;

export function quietGit(run: RawRun, ms: number = GIT_QUIET_MS): Run {
  const env = {
    ...process.env,
    GIT_TERMINAL_PROMPT: "0",
    GIT_SSH_COMMAND: "ssh -o BatchMode=yes",
  };
  return (argv, cwd) => run(argv, cwd, env, ms);
}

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
  by: string | null;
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
  if (!version) return null;
  const log = await git(
    "log",
    "-1",
    "--format=%an%n%ae",
    ref,
    "--",
    "package.json",
  );
  return { version, ref, by: log.code === 0 ? mover(log.out) : null };
}

export function mover(out: string): string | null {
  const [name, email] = out.split("\n").map((l) => l.trim());
  const login = /^(?:\d+\+)?([A-Za-z0-9-]+)@users\.noreply\.github\.com$/.exec(
    email ?? "",
  )?.[1];
  return login ? `@${login}` : name || null;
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
  upTo = ref,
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
  const known = await git("merge-base", "--is-ancestor", upTo, ref);
  if (known.code !== 0)
    return { ok: false, code: "failed", why: `${upTo} isn't on ${ref}` };
  const merged = await git("merge", "--ff-only", "--quiet", upTo);
  return merged.code === 0
    ? { ok: true }
    : { ok: false, code: "failed", why: merged.out.trim().slice(-300) };
}

export const NO_MAINTAINER_SUBJECT = "record:den-no-maintainer";

export async function hasOrigin(root: string, run: Run): Promise<boolean> {
  const remote = await run(["git", "remote"], root);
  return (
    remote.code === 0 &&
    remote.out.split("\n").some((l) => l.trim() === "origin")
  );
}

export async function remoteInfo(
  root: string,
  name: string,
  raw: RawRun,
): Promise<{ version: string; by: string | null } | null | false> {
  const run = quietGit(raw);
  if (!(await hasOrigin(root, run))) return false;
  return await readRemotePin(root, name, run);
}

export async function remoteVersion(
  root: string,
  name: string,
  raw: RawRun,
): Promise<string | null | false> {
  const r = await remoteInfo(root, name, raw);
  return r ? r.version : r;
}

export async function syncPin(
  root: string,
  name: string,
  to: string,
  raw: RawRun,
  role: () => { role: "lead" | "follower" },
): Promise<string | null> {
  if (role().role === "lead") return null;
  const run = quietGit(raw);
  const r = await readRemotePin(root, name, run);
  if (!r) return null;
  const local = localPin(root, name);
  if (local && !semver.gt(r.version, local)) return null;
  if (r.version !== to)
    return `Den didn't update to ${to}: the distribution is pinned to ${r.version}, so that is the version it follows`;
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

export function roleDeps(
  config: () => {
    role: "lead" | "follower";
    roleWhy: RoleWhy;
    teamVersion: FollowMode;
  },
  deps: () => { store: Pick<NotificationStore, "add" | "list"> },
) {
  return {
    role: () => config().role,
    teamMode: () => config().teamVersion,
    maintainerWhy: () => config().roleWhy,
    noMaintainerNote: () =>
      deps()
        .store.list()
        .some((n) => n.subject === NO_MAINTAINER_SUBJECT) ||
      deps().store.add({
        kind: "waiting",
        subject: NO_MAINTAINER_SUBJECT,
        scope: "workspace/den-server",
        text: "Nobody maintains this Den's version, so it no longer follows new Den releases",
        msg: {
          key: "bell.m.noMaintainer",
          vars: {},
        },
        link: "/server-agent",
      }),
  };
}

export function pinDeps(root: () => string, name: string, run: RawRun) {
  let by: string | null = null;
  return {
    pinned: () => localPin(root(), name),
    remotePin: async () => {
      const r = await remoteInfo(root(), name, run);
      by = r ? r.by : null;
      return r ? r.version : r;
    },
    pinBy: async () => by,
  };
}
