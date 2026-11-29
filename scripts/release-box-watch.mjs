#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";

const SELF = "box-watch";
const WORKFLOW = "release-dry-run.yml";
const QUEUED = new Set(["queued", "waiting", "pending", "requested"]);

export function minutesOf(text) {
  const n = Number(text);
  return text !== "" && text !== undefined && Number.isFinite(n) && n > 0
    ? n
    : 10;
}

const LAST = "gates / pack";

export function decide(jobs, nowMs, minutes, idleBefore = false, self = SELF) {
  const others = jobs.filter((j) => j.name !== self);
  const box = others.filter((j) => (j.labels ?? []).includes("self-hosted"));
  const running = box.some((j) => j.status === "in_progress");
  const lastEnd = Math.max(
    0,
    ...box.map((j) => Date.parse(j.completed_at ?? "") || 0),
  );
  const stale = box.find(
    (j) =>
      QUEUED.has(j.status) &&
      nowMs - Math.max(Date.parse(j.created_at), lastEnd) >= minutes * 60_000,
  );
  if (stale && !running) {
    return {
      fallback:
        `no box picked this up in ${minutes} min; the runner group may not allow ${WORKFLOW}. ` +
        `"${stale.name}" waited in the queue with no box job running, ` +
        `so the dry run starts again GitHub-hosted.`,
    };
  }
  const allDone = others.every((j) => j.status === "completed");
  if (
    allDone &&
    (others.some((j) => j.name === LAST) || (idleBefore && others.length > 0))
  )
    return "done";
  return "wait";
}

export function idle(jobs, self = SELF) {
  const others = jobs.filter((j) => j.name !== self);
  return others.length > 0 && others.every((j) => j.status === "completed");
}

function gh(args) {
  return execFileSync("gh", args, {
    encoding: "utf-8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 60_000,
  });
}

function jobsOf(repo, run) {
  const out = gh([
    "api",
    `repos/${repo}/actions/runs/${run}/jobs?per_page=100`,
    "--jq",
    "[.jobs[] | {name, status, labels, created_at, completed_at}]",
  ]);
  return JSON.parse(out);
}

async function watch() {
  const repo = process.env.GITHUB_REPOSITORY;
  const run = process.env.GITHUB_RUN_ID;
  const ref = process.env.GITHUB_REF_NAME;
  if (!repo || !/^\d+$/.test(run ?? "") || !ref) {
    console.error(
      "box watch: GITHUB_REPOSITORY, GITHUB_RUN_ID and GITHUB_REF_NAME are needed",
    );
    return 1;
  }
  const minutes = minutesOf(process.env.WAIT_MINUTES ?? "");
  console.log(`box watch: a box job may wait ${minutes} min in the queue`);
  let misses = 0;
  let idleBefore = false;
  for (;;) {
    let jobs;
    try {
      jobs = jobsOf(repo, run);
      misses = 0;
    } catch {
      if (++misses >= 5) {
        console.error(
          "box watch: couldn't read this run's jobs 5 times in a row",
        );
        return 1;
      }
      await new Promise((r) => setTimeout(r, 30_000));
      continue;
    }
    const v = decide(jobs, Date.now(), minutes, idleBefore);
    idleBefore = idle(jobs);
    if (v === "done") {
      console.log("box watch: every job has finished");
      return 0;
    }
    if (typeof v === "object") {
      console.log(`::warning::${v.fallback}`);
      try {
        gh(["workflow", "run", WORKFLOW, "--repo", repo, "--ref", ref]);
      } catch (e) {
        const line = String(e?.stderr ?? "")
          .split("\n")[0]
          .slice(0, 200);
        console.error(`box watch: couldn't start the hosted run: ${line}`);
        return 1;
      }
      console.log(
        `box watch: started ${WORKFLOW} on ${ref} by hand (GitHub-hosted); this run will be cancelled`,
      );
      return 0;
    }
    await new Promise((r) => setTimeout(r, 30_000));
  }
}

function decideCli([file, now, minutes, idleBefore]) {
  let jobs;
  try {
    jobs = JSON.parse(fs.readFileSync(file, "utf-8")).jobs;
    if (!Array.isArray(jobs)) throw new Error("no jobs");
  } catch {
    console.error("box watch: the jobs file can't be read");
    return 2;
  }
  const v = decide(
    jobs,
    Date.parse(now),
    minutesOf(minutes ?? ""),
    idleBefore === "yes",
  );
  console.log(typeof v === "object" ? `fallback\n${v.fallback}` : v);
  return 0;
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === "watch") process.exit(await watch());
else if (cmd === "decide") process.exit(decideCli(rest));
else {
  console.error(
    "usage: release-box-watch.mjs watch | decide <jobs.json> <now> <minutes> [yes]",
  );
  process.exit(2);
}
