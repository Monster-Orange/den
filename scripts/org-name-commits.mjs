#!/usr/bin/env node
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { orgHitsWide, orgPatterns } from "./org-names.js";

const [mode, arg] = process.argv.slice(2);
const patterns = orgPatterns();

if (mode === "--message") {
  if (patterns.length === 0) process.exit(0);
  const text = readFileSync(arg, "utf-8")
    .split("\n")
    .filter((l) => !l.startsWith("#"))
    .join("\n");
  const hits = orgHitsWide(text, patterns);
  if (hits.length) {
    console.error(
      `org-name check: this commit message matches pattern ${hits
        .map((h) => `#${h.index}`)
        .join(", #")}. Reword it; no org's names in this public repo.`,
    );
    process.exit(1);
  }
  process.exit(0);
}

const range = mode;
if (!range || !range.includes("..")) {
  console.error(
    "usage: org-name-commits.mjs <base>..<head> | --message <file>",
  );
  process.exit(2);
}
if (patterns.length === 0) {
  console.error(
    "org-name commits: no patterns (set DEN_ORG_NAMES or DEN_ORG_NAMES_FILE)",
  );
  process.exit(2);
}
const [base] = range.split("..");
if (/^0+$/.test(base)) {
  console.log("org-name commits: no base, nothing to check");
  process.exit(0);
}

const PUBLIC = ["refs/remotes/origin/main", "refs/remotes/origin/next/queue"];
const known = PUBLIC.filter(
  (ref) =>
    spawnSync("git", ["rev-parse", "-q", "--verify", `${ref}^{commit}`], {
      stdio: "ignore",
    }).status === 0,
);
const shas = execFileSync(
  "git",
  ["rev-list", range, ...(known.length ? ["--not", ...known] : [])],
  { encoding: "utf-8" },
)
  .split("\n")
  .filter(Boolean);
let bad = 0;
for (const sha of shas) {
  const msg = execFileSync("git", ["show", "-s", "--format=%B", sha], {
    encoding: "utf-8",
  });
  const hits = orgHitsWide(msg, patterns);
  if (!hits.length) continue;
  bad++;
  const subject = msg.split("\n")[0];
  const shown = orgHitsWide(subject, patterns).length
    ? "(subject withheld)"
    : subject;
  console.log(
    `${sha.slice(0, 8)} ${shown} matches pattern ${hits
      .map((h) => `#${h.index}`)
      .join(", #")}`,
  );
}
if (bad) {
  console.error(`org-name commits: ${bad} commit message(s) with a hit`);
  process.exit(1);
}
console.log(`org-name commits: ${shas.length} message(s) clean`);
