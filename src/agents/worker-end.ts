import { execFile } from "child_process";
import * as path from "path";
import { agentTurnBusy, leftRunningOf, stopAgent } from "./lifecycle-cli.js";
import type { AgentsResolved } from "./deps-cli.js";
import {
  readRecord,
  writeRecord,
  type AgentRecord,
} from "../shared/agents/records.js";
import type { RotationPolicy } from "../shared/agents/rotation.js";
import { getRuntime } from "../shared/agents/runtimes.js";
import type { SessionInfo } from "../sessions/types.js";
import { ghPrState } from "../github/git/gh-pr-state.js";
import {
  ghIssueState,
  type IssueStateLookup,
} from "../github/git/gh-issue-state.js";
import { ghBranchPr, type BranchPrLookup } from "../github/git/gh-branch-pr.js";
import type { PrStateCheck } from "../shared/usage/report.js";
import { GateStore, gateDir } from "../gate/store.js";
import { tellWorkerEnded, type TellAgent } from "./worker-ended.js";
import { savedWork } from "./saved-work.js";

export const WORKER_END_GRACE_MS = 10 * 60_000;
export const WORKER_PR_GAP_MS = 5 * 60_000;
const SHARED = new Set(["main", "master", "next/queue"]);

export interface PrLookups {
  branchPr?: BranchPrLookup;
  prState?: PrStateCheck;
  issueState?: IssueStateLookup;
  gateActors?: () => string[];
  tell?: TellAgent;
}

interface Seen {
  checkedAt: number;
  asked: string;
  merged: Set<string>;
  trees: Tree[];
  overSince?: number;
}

interface Tree {
  dir: string;
  branch?: string;
  mergedHead?: string;
}

const seen = new Map<string, Seen>();
const issuesSeen = new Map<string, { at: number; state: string }>();
const ISSUE_BRANCH = /^w\/(\d+)-/;

async function openIssue(
  d: AgentsResolved,
  rec: AgentRecord,
  trees: Tree[],
  owned: string[],
  now: number,
  o: PrLookups,
): Promise<"issue" | "unreadable" | null> {
  const numbers = [
    ...new Set(
      trees.flatMap((t) => {
        const n = ISSUE_BRANCH.exec(t.branch ?? "")?.[1];
        return n ? [Number(n)] : [];
      }),
    ),
  ];
  let unreadable = false;
  for (const n of numbers) {
    const key = `${d.stateDir()}\0${rec.id}\0${owned.join(" ")}\0${n}`;
    let got = issuesSeen.get(key);
    if (!got || (got.state !== "CLOSED" && now - got.at >= WORKER_PR_GAP_MS)) {
      let state = "";
      try {
        state = (
          await (o.issueState ?? ghIssueState(d.env))(n, { cwd: rec.cwd })
        )
          .trim()
          .toUpperCase();
      } catch {
        state = "";
      }
      got = { at: now, state };
      issuesSeen.set(key, got);
    }
    if (got.state === "OPEN") return "issue";
    if (got.state !== "CLOSED") unreadable = true;
  }
  return unreadable ? "unreadable" : null;
}

function run(cwd: string, args: string[]) {
  return new Promise<{ ok: boolean; out: string }>((res) => {
    execFile("git", args, { cwd, timeout: 15_000 }, (e, stdout) =>
      res({ ok: !e, out: String(stdout).trim() }),
    );
  });
}

async function git(cwd: string, args: string[]): Promise<string | null> {
  const r = await run(cwd, args);
  return r.ok && r.out ? r.out : null;
}

async function ownBranch(cwd: string): Promise<string | null> {
  const branch = await git(cwd, ["symbolic-ref", "--short", "-q", "HEAD"]);
  if (!branch || SHARED.has(branch)) return null;
  const main = await git(cwd, [
    "symbolic-ref",
    "--short",
    "-q",
    "refs/remotes/origin/HEAD",
  ]);
  return main === `origin/${branch}` ? null : branch;
}

async function ownDirs(cwd: string, names: string[]): Promise<string[]> {
  if (!names.length) return [cwd];
  const listed = (await git(cwd, ["worktree", "list", "--porcelain"])) ?? "";
  const mine = listed
    .split("\n")
    .filter((l) => l.startsWith("worktree "))
    .map((l) => l.slice("worktree ".length))
    .filter((dir) => names.includes(path.basename(dir)));
  return [...new Set([cwd, ...mine])];
}

const BASES = [
  "refs/remotes/origin/HEAD",
  "refs/remotes/origin/main",
  "refs/remotes/origin/master",
  "refs/remotes/origin/next/queue",
];

async function unfinished(tree: Tree): Promise<boolean> {
  if (!(await ownBranch(tree.dir))) return false;
  const status = await run(tree.dir, ["status", "--porcelain"]);
  if (!status.ok || status.out) return true;
  if (!(await git(tree.dir, ["rev-parse", "-q", "--verify", "HEAD"])))
    return false;
  const bases: string[] = [];
  for (const ref of BASES)
    if (await git(tree.dir, ["rev-parse", "-q", "--verify", ref]))
      bases.push(ref);
  const ahead = await git(tree.dir, [
    "rev-list",
    "--count",
    "HEAD",
    ...(bases.length ? ["--not", ...bases] : []),
  ]);
  if (ahead === "0") return false;
  if (!tree.mergedHead) return true;
  return !(
    await run(tree.dir, [
      "merge-base",
      "--is-ancestor",
      "HEAD",
      tree.mergedHead,
    ])
  ).ok;
}

const folderOf = async (cwd: string): Promise<string> =>
  (await git(cwd, ["rev-parse", "--show-toplevel"])) ?? path.resolve(cwd);

async function sharesFolder(
  rec: AgentRecord,
  running: AgentRecord[],
): Promise<boolean> {
  const others = running.filter((o) => o.id !== rec.id);
  const mine = await folderOf(rec.cwd);
  return (await Promise.all(others.map((o) => folderOf(o.cwd)))).includes(mine);
}

function keepOwn(
  d: AgentsResolved,
  id: string,
  key: "ownPrs" | "ownTrees",
  values: string[],
): string[] {
  const now = readRecord(d.stateDir(), id);
  const had = now?.[key] ?? [];
  const all = [...new Set([...had, ...values])];
  if (now && all.length > had.length)
    writeRecord(d.stateDir(), { ...now, [key]: all });
  return all;
}

async function lookUp(
  d: AgentsResolved,
  rec: AgentRecord,
  made: { urls: string[]; trees: string[] },
  running: AgentRecord[],
  now: number,
  o: PrLookups,
): Promise<Seen> {
  const key = `${d.stateDir()}\0${rec.id}`;
  const names = keepOwn(d, rec.id, "ownTrees", made.trees);
  const prs = keepOwn(d, rec.id, "ownPrs", made.urls);
  const asked = [...prs, ...names].join(" ");
  const was = seen.get(key);
  if (was && was.asked === asked && now - was.checkedAt < WORKER_PR_GAP_MS)
    return was;
  const next: Seen = {
    checkedAt: now,
    asked,
    merged: new Set(was?.merged),
    trees: [],
  };
  const states = new Map<string, string>();
  const shared = await sharesFolder(rec, running);
  for (const dir of await ownDirs(rec.cwd, names)) {
    const branch = await ownBranch(dir);
    if (!branch) continue;
    const found = await (o.branchPr ?? ghBranchPr(d.env))(branch, { cwd: dir });
    const mine =
      found && (!shared || dir !== rec.cwd || prs.includes(found.url))
        ? found
        : null;
    if (mine) states.set(mine.url, mine.state);
    next.trees.push({
      dir,
      branch,
      ...(mine?.state === "MERGED" ? { mergedHead: mine.headRefOid } : {}),
    });
  }
  const owned = keepOwn(d, rec.id, "ownPrs", [...states.keys()]);
  next.asked = [...owned, ...names].join(" ");
  let over = owned.length > 0;
  for (const url of owned) {
    let state = next.merged.has(url) ? "MERGED" : states.get(url);
    if (state === undefined) {
      const got = await (o.prState ?? ghPrState(d.env))(url, { cwd: rec.cwd });
      state = (typeof got === "string" ? got : got?.state) ?? "";
    }
    state = state.trim().toUpperCase();
    if (state === "MERGED") next.merged.add(url);
    else if (state !== "CLOSED") over = false;
  }
  if (over) next.overSince = was?.overSince ?? now;
  seen.set(key, next);
  return next;
}

function gateActorsNow(env: NodeJS.ProcessEnv): string[] {
  return new GateStore({ dir: gateDir(env) })
    .peekAll()
    .flatMap((e) => (e.actor ? [e.actor] : []));
}

export function slotHolders(
  env: NodeJS.ProcessEnv,
  ids: readonly string[],
): string[] {
  const held = new Set(
    new GateStore({ dir: gateDir(env) })
      .peekAll()
      .flatMap((e) => (e.grantedAt && e.actor ? [e.actor] : [])),
  );
  return ids.filter((id) => held.has(`agent:${id}`));
}

function keepFor(d: AgentsResolved, id: string, why: string[]): boolean {
  const now = readRecord(d.stateDir(), id);
  if (now && (now.keptFor ?? []).join() !== why.join()) {
    const { keptFor: _was, ...rest } = now;
    writeRecord(d.stateDir(), why.length ? { ...rest, keptFor: why } : rest);
  }
  return why.length > 0;
}

export async function endFinishedWorker(
  d: AgentsResolved,
  rec: AgentRecord,
  s: SessionInfo,
  pol: RotationPolicy,
  running: AgentRecord[],
  now: Date,
  o: PrLookups = {},
): Promise<boolean> {
  if (pol.standing !== false || !pol.onPrMerged || rec.stoppedAt) return false;
  const made = getRuntime(rec.runtime)?.createdPrs?.(rec, d.env) ?? {
    urls: [],
    trees: [],
  };
  let pr: Seen;
  try {
    pr = await lookUp(d, rec, made, running, now.getTime(), o);
  } catch {
    return false;
  }
  if (pr.overSince === undefined) return false;
  const owned = readRecord(d.stateDir(), rec.id)?.ownPrs ?? [];
  if (owned.every((u) => rec.endedFor?.includes(u))) return false;
  let gated: boolean;
  try {
    gated = (o.gateActors?.() ?? gateActorsNow(d.env)).includes(
      `agent:${rec.id}`,
    );
  } catch {
    gated = true;
  }
  if (gated || (await agentTurnBusy(d, rec, s)) !== false) {
    pr.overSince = now.getTime();
    return false;
  }
  if (now.getTime() - pr.overSince < WORKER_END_GRACE_MS) return false;
  if ((await leftRunningOf(d, rec, s)).length) return false;
  const why: string[] = savedWork(d.stateDir(), rec);
  for (const tree of pr.trees)
    if (await unfinished(tree)) {
      why.push("work");
      break;
    }
  if (!why.length) {
    const issue = await openIssue(d, rec, pr.trees, owned, now.getTime(), o);
    if (issue) why.push(issue);
  }
  if (keepFor(d, rec.id, why)) return false;
  await stopAgent(d, rec.id, rec.workspace, { only: s.ref.id });
  const after = readRecord(d.stateDir(), rec.id);
  seen.delete(`${d.stateDir()}\0${rec.id}`);
  if (!after?.stoppedAt) return true;
  writeRecord(d.stateDir(), {
    ...after,
    endedFor: owned,
    endedBy: { stoppedAt: after.stoppedAt, why: "pr_done", prs: owned },
  });
  await tellWorkerEnded(d, after, owned, o.tell);
  return true;
}
