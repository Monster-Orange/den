import { decide, entryOf, greenRuns } from "./release-tree-check.mjs";

export const QUEUE = "origin/next/queue";
export const BACKOFF_MS = [5_000, 15_000, 45_000];

export class Step extends Error {
  constructor(step, code, cause) {
    super(`${step}: ${code}`);
    this.step = step;
    this.code = code;
    this.cause = cause;
  }
}

export const tryStep = async (step, fn) => {
  try {
    return await fn();
  } catch (e) {
    throw e instanceof Step ? e : new Step(step, `${step}-failed`, e);
  }
};

export const redact = (text) =>
  String(text ?? "")
    .replace(/\b(?:gh[a-z]_|github_pat_)[A-Za-z0-9_]+/g, "***")
    .replace(/\/\/[^/\s@]+@/g, "//***@")
    .replace(/(authorization:\s*(?:bearer|token|basic)?\s*)\S+/gi, "$1***")
    .replace(/((?:token|secret|password|sig)=)[^&\s]+/gi, "$1***")
    .slice(0, 2000);

export const isAncestor = (git, a, b) => {
  try {
    git(["merge-base", "--is-ancestor", a, b]);
    return true;
  } catch (e) {
    if (e.status === 1) return false;
    throw e;
  }
};

export const retrier =
  ({ sleep, out }) =>
  async (step, fn) => {
    for (let i = 0; ; i++) {
      try {
        return await fn();
      } catch (e) {
        if (i >= BACKOFF_MS.length) throw new Step(step, `${step}-failed`, e);
        out(`train: retry ${step} ${i + 1}: ${redact(e.message)}`);
        await sleep(BACKOFF_MS[i]);
      }
    }
  };

export function testedLookup({ repo, get, testedOf }) {
  const read = new Map();
  const entries = (runs) =>
    runs
      .map((r) => {
        const key = `${r.id}:${r.run_attempt}`;
        const tested = read.get(key) ?? testedOf(repo, r.id);
        if (tested) read.set(key, tested);
        return entryOf(r, tested);
      })
      .filter(Boolean);
  return async (sha) => {
    const base = `repos/${repo}/actions/workflows/ci.yml/runs`;
    const head = get(`${base}?head_sha=${sha}&per_page=100`)?.workflow_runs;
    const own = entries(
      (head ?? []).filter(
        (r) =>
          r.conclusion === "success" &&
          (r.event === "pull_request" || r.event === "merge_group"),
      ),
    );
    return own.length ? own : entries(greenRuns(get, repo, sha));
  };
}

export const treeIsTested = (tree, green) =>
  decide({ tree, green, statuses: [], context: "", required: false }).ok;

export async function openOrResume(
  deps,
  { branch, title, body, holds, build },
) {
  const { git, pr } = deps;
  let head = await tryStep("push-branch", () => {
    const line = git(["ls-remote", "origin", `refs/heads/${branch}`]);
    if (!line) return null;
    git(["fetch", "origin", branch]);
    return line.split(/\s/)[0];
  });
  let n = head ? await tryStep("open-pr", () => pr.find(branch)) : null;
  if (head && !(await tryStep("push-branch", () => holds(head)))) {
    if (n) await tryStep("open-pr", () => pr.close(n));
    await tryStep("push-branch", () =>
      git(["push", "origin", `:refs/heads/${branch}`]),
    );
    head = null;
    n = null;
  }
  if (!head) {
    const commit = await build();
    await tryStep("push-branch", () =>
      git(["push", "origin", `${commit}:refs/heads/${branch}`]),
    );
  }
  return (
    n ?? (await tryStep("open-pr", () => pr.open({ branch, title, body })))
  );
}

export async function waitMerge(deps, { n, branch, fits }) {
  const { git, pr, sleep } = deps;
  const retry = retrier(deps);
  const wait = (fn) => retry("wait-merge", fn);
  const end = Date.now() + (deps.mergeWaitMs ?? 7_200_000);
  let updated = false;
  let merging = false;
  let waitingSince = null;
  let proof = [];
  const required = await wait(() => pr.required());
  for (;;) {
    const v = await wait(() => pr.view(n));
    if (v.state === "MERGED") return { commit: v.mergeCommit, proof };
    if (v.state === "CLOSED") throw new Step("wait-merge", "version-pr-closed");
    if (v.checks === "red") {
      await wait(() => pr.close(n));
      throw new Step("wait-merge", "version-pr-red");
    }
    if (v.state === "OPEN" && v.checks === "green" && !merging) {
      await wait(() => git(["fetch", "origin", "next/queue", branch]));
      let would = null;
      try {
        would = git(["merge-tree", "--write-tree", QUEUE, v.head]);
      } catch {
        would = null;
      }
      const fit = would ? await wait(() => fits(would, v.head)) : null;
      if (fit) {
        proof = fit;
        const missing = required.filter(
          (c) => String(v.contexts?.[c] ?? "").toUpperCase() !== "SUCCESS",
        );
        if (!missing.length) {
          await retry("merge-pr", async () => {
            try {
              await pr.merge(n, v.head);
            } catch (e) {
              if ((await pr.view(n)).state !== "MERGED") throw e;
            }
          });
          merging = true;
          continue;
        }
        waitingSince ??= Date.now();
        if (Date.now() - waitingSince > (deps.requiredWaitMs ?? 1_200_000))
          throw new Step("wait-merge", "required-check-missing");
      } else {
        if (updated) throw new Step("wait-merge", "version-pr-behind");
        updated = true;
        await retry("update-branch", async () => {
          try {
            await pr.update(n);
          } catch (e) {
            if ((await pr.view(n)).head === v.head) throw e;
          }
        });
      }
    }
    if (Date.now() > end) throw new Step("wait-merge", "wait-merge-timeout");
    await sleep(60_000);
  }
}
