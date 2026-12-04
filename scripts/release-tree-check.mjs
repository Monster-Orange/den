#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const DEFAULT_POSTER = "github-actions[bot]";

/**
 * The rule. A tree is tested when a green ci.yml run (pull request or
 * merge queue) has it. When `required` (DEN_BED_REQUIRED "true"), the bed's
 * status must say so too, and only the bed's own poster counts: `poster`
 * (DEN_BED_POSTER, default github-actions[bot]) is matched exactly but in
 * any case against each status's creator. Every agent on the bed's machine
 * shares one gh login, so a status from any other login proves nothing. Of
 * the poster's statuses on commits with this tree, the newest decides.
 *
 * @param {{ tree: string,
 *   green: { tree: string, sha: string, run: number, attempt?: number, event?: string }[],
 *   statuses: { tree: string, sha: string, context: string, state: string,
 *     creator: string, at: string }[],
 *   context: string, poster?: string, required?: boolean }} o
 * @returns {{ ok: boolean, line: string }}
 */
export function decide({ tree, green, statuses, context, poster, required }) {
  const same = green.filter((g) => g.tree === tree);
  if (!same.length)
    return {
      ok: false,
      line: `tree ${tree}: no green pull-request or merge-queue CI run recorded this tree as tested, so it was never tested (the newest 100 runs per event, and the tag's own runs, are searched)`,
    };
  const full = same.filter((g) => g.selection === "all");
  if (!full.length)
    return {
      ok: false,
      line: `tree ${tree}: green CI run(s) ${same.map((g) => g.run).join(", ")} ran only the affected tests, not the full suite`,
    };
  const run = full.find((g) => (g.attempt ?? 1) === 1);
  if (!run)
    return {
      ok: false,
      line: `tree ${tree}: green full-suite CI ${full.map((g) => `run ${g.run} attempt ${g.attempt}`).join(", ")} came from a re-run, and a re-run's green doesn't count as tested: a red is fixed in a fresh head, never re-run to green`,
    };
  const ran = `${run.event === "merge_group" ? "merge_group" : "pull-request CI"} run ${run.run} attempt ${run.attempt ?? 1} on ${run.sha.slice(0, 8)}`;
  if (!required)
    return {
      ok: true,
      line: `tree ${tree}: tested (${ran}; the bed's ${context} status isn't required: DEN_BED_REQUIRED isn't "true")`,
    };
  poster = (poster ?? "").trim() || DEFAULT_POSTER;
  const who = poster.toLowerCase();
  const mine = statuses
    .filter(
      (s) =>
        s.tree === tree &&
        s.context === context &&
        String(s.creator ?? "").toLowerCase() === who,
    )
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  if (!mine.length)
    return {
      ok: false,
      line: `tree ${tree}: ${ran} passed, but there is no ${context} status from ${poster} on a commit with this tree`,
    };
  const newest = mine[0];
  if (newest.state === "success")
    return {
      ok: true,
      line: `tree ${tree}: tested (${ran}, ${context} success from ${poster} on ${newest.sha.slice(0, 8)})`,
    };
  return {
    ok: false,
    line: `tree ${tree}: ${ran} passed, but ${poster}'s newest ${context} is ${newest.state}, not success`,
  };
}

/**
 * The green runs whose `tested` artifact may count for `tree`:
 * - ci.yml's own runs (by path), with `tree` at their head (on a pull
 *   request the tested tree is the merge with its base, so the artifact
 *   decides; this only narrows what is downloaded);
 * - from this repository, never a fork;
 * - whose head has the release's own ci.yml (`ci_blob`, attached by the
 *   caller): the workflow that wrote the artifact is the release's.
 *
 * @param {object[]} runs @param {string} tree
 * @param {{ repo: string, ciBlob: string }} o
 */
export function candidates(runs, tree, { repo, ciBlob }) {
  return runs.filter(
    (r) =>
      r.path === ".github/workflows/ci.yml" &&
      r.head_commit?.tree_id === tree &&
      String(r.head_repository?.full_name ?? "").toLowerCase() ===
        String(repo).toLowerCase() &&
      !!r.ci_blob &&
      r.ci_blob === ciBlob,
  );
}

export function greenRuns(get, repo, sha) {
  const base = `repos/${repo}/actions/workflows/ci.yml/runs`;
  const lists = [
    ...["pull_request", "merge_group"].map(
      (e) =>
        get(`${base}?event=${e}&status=success&per_page=100`)?.workflow_runs ??
        [],
    ),
    get(`${base}?head_sha=${sha}&per_page=100`)?.workflow_runs ?? [],
  ];
  const seen = new Map();
  for (const r of lists.flat())
    if (
      r.conclusion === "success" &&
      (r.event === "pull_request" || r.event === "merge_group") &&
      !seen.has(r.id)
    )
      seen.set(r.id, r);
  return [...seen.values()];
}

export function entryOf(run, tested) {
  if (!tested || typeof tested.tree !== "string" || !tested.tree) return null;
  return {
    tree: tested.tree,
    sha: run.head_sha,
    run: run.id,
    attempt: Math.max(
      Number(tested.attempt ?? 1),
      Number(run.run_attempt ?? 1),
    ),
    selection: tested.selection === "all" ? "all" : "affected",
    event: String(tested.event ?? ""),
  };
}

const git = (...a) =>
  execFileSync("git", a, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
const gh = (p) =>
  JSON.parse(
    execFileSync("gh", ["api", p], { encoding: "utf8", maxBuffer: 64 << 20 }),
  );
function blobAt(sha) {
  try {
    git("cat-file", "-e", `${sha}^{commit}`);
  } catch {
    try {
      git("fetch", "-q", "origin", sha);
    } catch {
      return null;
    }
  }
  try {
    return git("rev-parse", `${sha}:.github/workflows/ci.yml`);
  } catch {
    return null;
  }
}

export function testedOf(repo, runId) {
  const art = (
    gh(`repos/${repo}/actions/runs/${runId}/artifacts?name=tested`).artifacts ??
    []
  )
    .filter((a) => a.name === "tested" && !a.expired)
    .sort((a, b) =>
      String(b.created_at).localeCompare(String(a.created_at)),
    )[0];
  if (!art) return null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tested-"));
  try {
    const zip = path.join(dir, "tested.zip");
    fs.writeFileSync(
      zip,
      execFileSync(
        "gh",
        ["api", `repos/${repo}/actions/artifacts/${art.id}/zip`],
        {
          maxBuffer: 16 << 20,
        },
      ),
    );
    return JSON.parse(
      execFileSync("unzip", ["-p", zip, "tested.json"], { encoding: "utf8" }),
    );
  } catch {
    return null;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export function newestDevTag(version) {
  const tags = git("tag", "-l", `v${version}-dev.*`)
    .split("\n")
    .filter(Boolean);
  const n = (t) => Number(/-dev\.(\d+)$/.exec(t)?.[1] ?? -1);
  return tags.sort((a, b) => n(b) - n(a))[0] ?? null;
}

export function appliedTree(tag, version) {
  const kit = JSON.parse(
    git("show", "HEAD:packages/den-ui/package.json"),
  ).version;
  const log = git("show", "HEAD:CHANGELOG.md");
  const esc = version.replace(/\./g, "\\.");
  const date = new RegExp(
    `^## \\[${esc}\\] - (\\d{4}-\\d{2}-\\d{2})$`,
    "m",
  ).exec(log)?.[1];
  if (!date)
    return { error: `CHANGELOG.md has no dated "## [${version}]" entry` };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "release-tree-"));
  try {
    git("worktree", "add", "-q", "--detach", dir, `${tag}^{commit}`);
    execFileSync(
      process.execPath,
      [
        path.join(
          path.dirname(fileURLToPath(import.meta.url)),
          "release-dry-run.mjs",
        ),
        "apply",
        version,
        kit,
        date,
      ],
      { cwd: dir, stdio: ["ignore", "ignore", "inherit"] },
    );
    execFileSync("git", ["add", "-A"], { cwd: dir });
    return {
      tree: execFileSync("git", ["write-tree"], {
        cwd: dir,
        encoding: "utf8",
      }).trim(),
    };
  } finally {
    try {
      git("worktree", "remove", "--force", dir);
    } catch {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
}

function main(version) {
  if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) {
    console.error("::error::usage: release-tree-check.mjs <X.Y.Z>");
    return 2;
  }
  const repo = process.env.GITHUB_REPOSITORY;
  const context = process.env.DEN_BED_CONTEXT || "den/bed";
  const tag = newestDevTag(version);
  if (!tag) {
    console.error(
      `::error::no dev tag v${version}-dev.N: there is no tested candidate to release`,
    );
    return 1;
  }
  const head = git("rev-parse", "HEAD^{tree}");
  const tagTree = git("rev-parse", `${tag}^{tree}`);
  if (head !== tagTree) {
    const a = appliedTree(tag, version);
    if (a.error || a.tree !== head) {
      console.error(
        `::error::this commit's tree (${head}) isn't ${tag} with the release's versions applied` +
          (a.error ? `: ${a.error}` : ` (that would be ${a.tree})`) +
          ": the release commit may change only the versions and the changelog date",
      );
      return 1;
    }
  }
  console.log(
    `${tag} (${tagTree}) is the tested candidate; this commit only sets the release's versions`,
  );
  const ciBlob = blobAt("HEAD");
  const green = [];
  const runs = greenRuns(
    (p) => gh(p),
    repo,
    git("rev-parse", `${tag}^{commit}`),
  );
  for (const r of runs)
    if (r.head_commit?.tree_id === tagTree) r.ci_blob = blobAt(r.head_sha);
  for (const r of candidates(runs, tagTree, { repo, ciBlob })) {
    const e = entryOf(r, testedOf(repo, r.id));
    if (e) green.push(e);
  }
  const required = process.env.DEN_BED_REQUIRED === "true";
  const shas = new Set([
    git("rev-parse", `${tag}^{commit}`),
    ...green.filter((g) => g.tree === tagTree).map((g) => g.sha),
  ]);
  const statuses = [];
  if (required)
    for (const sha of shas)
      for (const s of gh(`repos/${repo}/commits/${sha}/statuses?per_page=100`))
        statuses.push({
          tree: tagTree,
          sha,
          context: s.context,
          state: s.state,
          creator: s.creator?.login ?? "",
          at: s.created_at,
        });
  const r = decide({
    tree: tagTree,
    green,
    statuses,
    context,
    poster: process.env.DEN_BED_POSTER,
    required,
  });
  if (r.ok) console.log(r.line);
  else console.error(`::error::${r.line}`);
  return r.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exit(main(process.argv[2]));
