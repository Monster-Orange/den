#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const REF = String.raw`(?:[\w.-]+\/[\w.-]+)?#\d+|https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/\d+`;
const KEYWORD = new RegExp(
  String.raw`\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?[ \t]+(?:${REF})`,
  "gi",
);

export function closingRefs(text) {
  return [...String(text ?? "").matchAll(KEYWORD)].map((m) => m[0]);
}

const RULE = "use Refs #N; issues close only with a live-proof comment";

function main() {
  const hits = [];
  for (const [where, text] of [
    ["pull request title", process.env.PR_TITLE],
    ["pull request body", process.env.PR_BODY],
  ])
    for (const h of closingRefs(text)) hits.push(`${where}: ${h}`);
  const range = process.argv[2];
  if (range) {
    const git = (...a) => execFileSync("git", a, { encoding: "utf-8" });
    const headRef = (process.env.PR_HEAD_REF ?? "").trim();
    const shared = git(
      "for-each-ref",
      "--format=%(refname)",
      "refs/remotes/origin/next/",
      "refs/remotes/origin/release/",
    )
      .split("\n")
      .filter((r) => r && r !== `refs/remotes/origin/${headRef}`);
    const tip = range.split("..")[1] || "HEAD";
    const added = git(
      "log",
      tip,
      "--diff-filter=A",
      "--format=%ct",
      "--",
      "scripts/no-close-keywords.mjs",
    )
      .split("\n")
      .filter(Boolean)
      .map(Number);
    const since = added.length ? Math.min(...added) : 0;
    const all = git("rev-list", "--count", range).trim();
    const log = git(
      "log",
      "--format=%H%x00%ct%x00%B%x01",
      range,
      ...(shared.length ? ["--not", ...shared] : []),
    );
    const fresh = log.split("\x01").filter((e) => e.trim());
    const onShared = Number(all) - fresh.length;
    const plural = (n) => `${n} commit${n === 1 ? "" : "s"}`;
    if (onShared > 0)
      console.log(
        `${plural(onShared)} already on a shared branch, not checked`,
      );
    const old = fresh.filter((e) => Number(e.trim().split("\0")[1]) < since);
    if (old.length)
      console.log(`${plural(old.length)} from before this check, not checked`);
    for (const entry of fresh) {
      const [sha, ct, body] = entry.trim().split("\0");
      if (!sha || Number(ct) < since) continue;
      for (const h of closingRefs(body))
        hits.push(`commit ${sha.slice(0, 8)}: ${h}`);
    }
  }
  if (hits.length) {
    for (const h of hits) console.error(`closing keyword in the ${h}`);
    console.error(
      `::error::A closing keyword closes the issue with no proof: ${RULE}.`,
    );
    process.exit(1);
  }
  console.log("no closing keywords");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
