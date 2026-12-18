#!/usr/bin/env node
import * as fs from "node:fs";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";

const q = createRequire(import.meta.url)("../tests/quarantine.cjs");

const ISSUE_REF = /(?:#|\bissues? )(\d+(?:(?:, | and )\d+)*)/gi;
const FILE_ISSUE = /-(\d{2,5})(?:\.[a-z]+)*\.test\.[cm]?[jt]s$/;

const issuesIn = (text) =>
  [...text.matchAll(ISSUE_REF)].flatMap((m) => m[1].match(/\d+/g).map(Number));

export function changelogItems(text, version) {
  const out = new Set();
  let inRelease = false;
  let known = false;
  for (const line of text.split("\n")) {
    if (line.startsWith("## ")) {
      inRelease = line.startsWith(`## [${version}]`);
      known = false;
    } else if (line.startsWith("### ")) known = /known issues/i.test(line);
    else if (inRelease && !known) for (const n of issuesIn(line)) out.add(n);
  }
  return out;
}

export function tagItems(message) {
  const line = message.split("\n").find((l) => /^\s*items\s*:/i.test(l));
  return line ? (line.match(/\d+/g) ?? []).map(Number) : [];
}

function proves(entry) {
  const file = FILE_ISSUE.exec(entry.file ?? "");
  return [
    entry.issue,
    ...(entry.items ?? []),
    ...issuesIn(entry.test ?? ""),
    ...(file ? [Number(file[1])] : []),
  ];
}

export async function blockingCode(entry, { max, today, items, issueOpen }) {
  if (q.neverQuarantined(entry)) return "core-journey";
  if (entry.guards === "security" || entry.guards === "approval")
    return "guards";
  if (entry.guards !== "none") return "unmarked";
  if (!(q.ageDays(entry.added, today) <= max)) return "stale";
  if (proves(entry).some((n) => items.has(n))) return "release-item";
  if (!(await issueOpen(entry.issue))) return "issue-not-open";
  return "";
}

export function knownIssues(entries) {
  if (!entries.length) return "";
  return [
    "## Known issues",
    "",
    "These quarantined tests ran apart and could not block this release:",
    "",
    ...entries.map((e) => `- #${e.issue}: \`${e.file}\` › ${e.test}`),
  ].join("\n");
}

function github(env) {
  const base = env.GITHUB_API_URL || "https://api.github.com";
  const headers = {
    accept: "application/vnd.github+json",
    ...(env.GH_TOKEN ? { authorization: `Bearer ${env.GH_TOKEN}` } : {}),
  };
  return async (path) => {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await fetch(
          `${base}/repos/${env.GITHUB_REPOSITORY}/${path}`,
          { headers, signal: AbortSignal.timeout(30_000) },
        );
        if (res.ok) return await res.json();
        console.warn(`::warning::GET ${path}: ${res.status}`);
        if (res.status === 404) return null;
      } catch (e) {
        console.warn(`::warning::GET ${path}: ${e.message}`);
      }
      if (attempt < 3) await delay(attempt * 2000);
    }
    return null;
  };
}

async function main(env = process.env) {
  const doc = q.loadQuarantine(env);
  const get = github(env);
  const version = (
    env.DEN_VERSION || JSON.parse(fs.readFileSync("package.json")).version
  ).replace(/-.*$/, "");
  const items = changelogItems(
    fs.readFileSync("CHANGELOG.md", "utf-8"),
    version,
  );
  const tag = env.GITHUB_REF_NAME ?? "";
  if (/^v.+-dev\.\d+$/.test(tag)) {
    const ref = await get(`git/ref/tags/${tag}`);
    if (ref?.object?.type === "tag") {
      const annotated = await get(`git/tags/${ref.object.sha}`);
      for (const n of tagItems(annotated?.message ?? "")) items.add(n);
    }
  }
  const seen = new Map();
  const issueOpen = async (n) => {
    if (!seen.has(n)) {
      const issue = await get(`issues/${n}`);
      seen.set(n, issue?.state === "open" && !issue.pull_request);
    }
    return seen.get(n);
  };
  const rules = {
    max: q.maxAgeDays(doc, env),
    today: new Date(),
    items,
    issueOpen,
  };
  const apart = [];
  const blocking = [];
  for (const entry of doc.entries) {
    const { file, test, issue, added } = entry;
    const code = await blockingCode(entry, rules);
    if (code) blocking.push({ file, test, issue, code });
    else apart.push({ file, test, issue, added });
  }
  const known = knownIssues(apart);
  const rows = blocking.map((e) => `- ${e.code}: #${e.issue} ${e.test}`);
  const summary = [
    `Release quarantine: ${apart.length} run apart, ${blocking.length} still block.`,
    ...rows,
    "",
    known,
    "",
  ].join("\n");
  process.stdout.write(summary);
  if (env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(env.GITHUB_STEP_SUMMARY, summary);
  if (env.GITHUB_OUTPUT)
    fs.appendFileSync(
      env.GITHUB_OUTPUT,
      [
        `list=${JSON.stringify({ entries: apart })}`,
        `blocking=${JSON.stringify(blocking)}`,
        "known<<DEN_KNOWN_ISSUES",
        known,
        "DEN_KNOWN_ISSUES",
        "",
      ].join("\n"),
    );
}

await main();
