#!/usr/bin/env node
import * as fs from "node:fs";
import * as path from "node:path";

const REQUIRED = [
  "fast",
  "pr",
  "den-ui-nav",
  "pr-shards",
  "pr-node22",
  "os-user-linux",
];

const summary = (lines) => {
  if (process.env.GITHUB_STEP_SUMMARY && lines.length)
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
};

function readJson(name, text) {
  try {
    return JSON.parse(text || "");
  } catch {
    console.error(`ci-ok: ${name} is missing or isn't JSON (run it from CI).`);
    process.exit(1);
  }
}

if (process.argv.includes("--steps")) {
  const steps = readJson("STEPS", process.env.STEPS);
  const at = process.argv.indexOf("--not-blocking");
  const quiet = at > 0 ? (process.argv[at + 1] ?? "").split(",") : [];
  const red = Object.entries(steps)
    .filter(([, s]) => s?.outcome === "failure")
    .map(([id]) => id);
  const failed = red.filter((id) => !quiet.includes(id));
  const quarantined = red.filter((id) => quiet.includes(id));
  for (const id of quarantined)
    console.log(`::warning::quarantined, not blocking: ${id}`);
  summary(
    quarantined.length
      ? ["### Quarantined, not blocking", ...quarantined.map((id) => `- ${id}`)]
      : [],
  );
  if (process.env.GITHUB_OUTPUT)
    fs.appendFileSync(
      process.env.GITHUB_OUTPUT,
      `failed=${failed.join(",")}\n`,
    );
  for (const id of failed) console.log(`::error::check failed: ${id}`);
  summary(
    failed.length
      ? ["### Checks that failed", ...failed.map((id) => `- ${id}`)]
      : [],
  );
  if (!failed.length) console.log("every check passed");
  process.exit(failed.length ? 1 : 0);
}

function jsonFiles(dir) {
  if (!dir || !fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return jsonFiles(p);
    return e.name.endsWith(".json") ? [p] : [];
  });
}

const ATTEMPT = /(?:^|[\\/])(shard-times-\d+)-attempt-(\d+)[\\/]/;

function newestAttempts(files) {
  const newest = new Map();
  for (const f of files) {
    const [, shard, n] = ATTEMPT.exec(f) ?? [];
    if (shard) newest.set(shard, Math.max(Number(n), newest.get(shard) ?? 0));
  }
  return files.filter((f) => {
    const [, shard, n] = ATTEMPT.exec(f) ?? [];
    return !shard || Number(n) === newest.get(shard);
  });
}

function failingFiles(dir) {
  const out = new Set();
  for (const f of newestAttempts(jsonFiles(dir))) {
    let r;
    try {
      r = JSON.parse(fs.readFileSync(f, "utf-8"));
    } catch {
      continue;
    }
    for (const t of Array.isArray(r?.testResults) ? r.testResults : [])
      if (t?.status === "failed" && typeof t.name === "string") {
        const at = t.name.search(/(^|\/)tests\//);
        out.add(at < 0 ? t.name : t.name.slice(at).replace(/^\//, ""));
      }
  }
  return [...out].sort();
}

const needs = readJson("NEEDS", process.env.NEEDS);
const pr = needs.pr?.outputs ?? {};
const picked = needs.fast?.outputs ?? {};
const maySkip = {
  "den-ui-nav": picked.nav !== "true",
  "pr-shards": picked.shards === "[]",
  "os-user-linux": picked.osuser !== "true",
};

let ok = true;
for (const job of REQUIRED) {
  const result = needs[job]?.result ?? "missing";
  const fine =
    result === "success" || (result === "skipped" && maySkip[job] === true);
  console.log(
    `${job}: ${result}${fine ? "" : result === "skipped" ? " (it had work to do)" : ""}`,
  );
  if (!fine) ok = false;
}
for (const job of Object.keys(needs))
  if (!REQUIRED.includes(job)) {
    console.log(`${job}: not checked by ci-ok (add it to REQUIRED)`);
    ok = false;
  }

const checks = (pr.failed ?? "").split(",").filter(Boolean);
const files = failingFiles(process.env.RESULTS);
if (checks.length) {
  console.log("Checks that failed:");
  for (const c of checks) console.log(`  ${c}`);
}
if (files.length) {
  console.log("Test files that failed:");
  for (const f of files) console.log(`  ${f}`);
}
summary([
  ...(checks.length
    ? ["### Checks that failed", ...checks.map((c) => `- ${c}`)]
    : []),
  ...(files.length
    ? ["### Test files that failed", ...files.map((f) => `- ${f}`)]
    : []),
]);
if (checks.length || files.length) ok = false;
process.exit(ok ? 0 : 1);
