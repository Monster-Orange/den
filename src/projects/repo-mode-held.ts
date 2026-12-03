import type {
  HeldAction,
  HeldAsker,
  HeldCheck,
} from "../approvals/approval-routes.js";
import type { TryResult } from "../approvals/held-actions.js";
import { line, reviewLines } from "../approvals/review-lines.js";
import { isServerScope } from "../shared/agents/server-agent.js";
import * as path from "path";
import { readCatalog } from "./environment-manager/catalog.js";
import {
  parseAddress,
  readWorkspacesFile,
} from "./environment-manager/workspaces.js";
import { getReposRoot } from "../shared/den-config.js";
import {
  branchProblem,
  switchRepoMode,
  type RepoMode,
  type RepoModeChange,
  type RepoModeResult,
} from "./repo-mode.js";

export interface RepoModeHeldDeps {
  workspaceExists: (workspace: string) => boolean;
  current: (
    repo: string,
    workspace: string,
  ) => { mode: RepoMode; branch?: string } | null;
  localPath: (repo: string) => string;
  switch: (c: RepoModeChange) => RepoModeResult;
  restart: (repo: string, workspace: string) => Promise<TryResult>;
}

const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;

const shown = (m: { mode: RepoMode; branch?: string }) =>
  m.mode === "managed" ? `managed (${m.branch ?? "main"})` : "dev-managed";

function checkRepoMode(
  d: RepoModeHeldDeps,
  a: Record<string, unknown>,
  who: HeldAsker | undefined,
): HeldCheck {
  const repo = str(a.repo);
  if (!repo) return { ok: false, error: "give repo: the repo's name" };
  const mode = a.mode;
  if (mode !== "managed" && mode !== "dev-managed")
    return { ok: false, error: "mode is managed or dev-managed" };
  const asked = str(a.branch);
  if (asked && mode !== "managed")
    return {
      ok: false,
      error: "a branch goes with managed: drop it, or ask for managed",
    };
  const branch = mode === "managed" ? (asked ?? "main") : undefined;
  const bad = branch === undefined ? null : branchProblem(branch);
  if (bad) return { ok: false, error: bad };
  const own =
    who?.project && !isServerScope(who.project) ? who.project : undefined;
  const workspace = str(a.workspace) ?? own;
  if (!workspace)
    return { ok: false, error: "name the project the repo is in" };
  if (own && workspace !== own)
    return {
      ok: false,
      error: `you work in project "${own}" and can switch its repos only, not project "${workspace}"'s`,
    };
  if (!d.workspaceExists(workspace))
    return { ok: false, error: `there is no project "${workspace}"` };
  const now = d.current(repo, workspace);
  if (!now)
    return {
      ok: false,
      error: `"${repo}" is not in project "${workspace}": add it first with repo_add`,
    };
  const to = { mode, ...(branch ? { branch } : {}) } as const;
  const up = a.up === true;
  if (shown(now) === shown(to) && !up)
    return {
      ok: false,
      error: `${repo} is already ${mode}${branch ? ` on ${branch}` : ""} in project "${workspace}": to run it again from there, ask with up: true`,
    };
  return {
    ok: true,
    args: {
      repo,
      workspace,
      mode,
      ...(branch ? { branch } : {}),
      ...(up ? { up: true } : {}),
    },
    summary: `run ${repo} ${mode === "managed" ? `from a managed clone of ${branch}` : "from your own checkout (dev-managed)"} in project "${workspace}"${up ? ", then restart it" : ""}`,
    params: {
      repo,
      project: workspace,
      from: shown(now),
      to: shown(to),
      ...(up ? { up: "1" } : {}),
    },
    ...reviewLines([
      branch
        ? line(
            `Clones ${repo} at ${branch}, or pulls it.`,
            "ap.det.repo_mode.clone",
            { repo, branch },
          )
        : line(
            `Points ${repo} at ${d.localPath(repo)}.`,
            "ap.det.repo_mode.path",
            { repo, path: d.localPath(repo) },
          ),
      ...(up
        ? [
            line(
              `Then restarts ${repo} from the new source.`,
              "ap.det.repo_mode.up",
              { repo },
            ),
          ]
        : []),
    ]),
  };
}

async function runRepoMode(
  d: RepoModeHeldDeps,
  a: Record<string, unknown>,
): Promise<unknown> {
  const repo = String(a.repo);
  const workspace = String(a.workspace);
  const mode = a.mode as RepoMode;
  let r: RepoModeResult;
  try {
    r = d.switch({
      workspace,
      repo,
      mode,
      ...(mode === "managed" ? { branch: String(a.branch ?? "main") } : {}),
      ...(mode === "dev-managed" ? { path: d.localPath(repo) } : {}),
    });
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  if (a.up !== true)
    return {
      ok: true,
      ...r,
      next: `running services keep the old source: start ${repo} again with service_try, or ask repo_mode with up: true`,
    };
  const restart = await d.restart(repo, workspace);
  return {
    ok: restart.ok,
    ...r,
    restart,
    ...(restart.ok
      ? {}
      : {
          next: `the switch is done but the restart failed: read restart.lines, then service_try ${repo}`,
        }),
  };
}

export function repoModeAction(d: RepoModeHeldDeps): HeldAction {
  return {
    check: (a, who) => checkRepoMode(d, a, who),
    run: (a) => runRepoMode(d, a),
  };
}

export function repoModeServerDeps(
  restart: RepoModeHeldDeps["restart"],
): RepoModeHeldDeps {
  const repoOf = (k: string) => parseAddress(k, readCatalog()).repoName;
  const services = (w: string) =>
    readWorkspacesFile().workspaces?.[w]?.services ?? {};
  return {
    workspaceExists: (w) => !!readWorkspacesFile().workspaces?.[w],
    current: (repo, w) => {
      const key = Object.keys(services(w)).find((k) => repoOf(k) === repo);
      const e = key ? services(w)[key] : undefined;
      if (!e) return null;
      return e.mode === "managed"
        ? { mode: "managed", branch: e.branch ?? "main" }
        : { mode: "dev-managed" };
    },
    localPath: (repo) => path.join(getReposRoot(), repo),
    switch: (c) => switchRepoMode({ ...c, repoOf }),
    restart,
  };
}
