#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ZERO = /^0+$/;
const DEV_TAG = /^refs\/tags\/(v.+-dev\..+)$/;
const FULL_MARKER = /^[ \t]*scope:[ \t]*full[ \t]*$/im;
const LINES = /\r\n|[\n\r\v\f\x85\u2028\u2029]/u;
const ITEMS_START = /^\s*items\b/iu;
const ITEMS_LINE =
  /^\s*items\s*(?::\s*(?<a>[#\p{Nd},\s]+)|=\s*\[(?<b>[#\p{Nd},\s]*)\])\s*$/iu;

export function tagItems(annotation) {
  const line = annotation.split(LINES).find((l) => ITEMS_START.test(l));
  if (line !== undefined) {
    const m = ITEMS_LINE.exec(line);
    const nums = m
      ? ((m.groups.a || m.groups.b || "").match(/\p{Nd}+/gu) ?? [])
      : [];
    if (!nums.length)
      return {
        error: `the items line isn't readable: '${line.trim().slice(0, 120)}' (want 'items: 455, 467')`,
      };
    return { items: [...new Set(nums)] };
  }
  return {
    items: [
      ...new Set([...annotation.matchAll(/#(\p{Nd}+)/gu)].map((m) => m[1])),
    ],
  };
}

export function devTagProblem(annotation) {
  const { items, error } = tagItems(annotation);
  if (error) return error;
  if (items.length || FULL_MARKER.test(annotation)) return null;
  return "has no items line: add 'items: <issue numbers>', or a line 'scope: full' to run the whole release bed on purpose";
}

function annotationOf(sha) {
  const git = (...a) => execFileSync("git", a, { encoding: "utf-8" });
  if (git("cat-file", "-t", sha).trim() !== "tag") return "";
  const raw = git("cat-file", "-p", sha);
  const body = raw.indexOf("\n\n");
  return body < 0 ? "" : raw.slice(body + 2);
}

function main() {
  let bad = 0;
  for (const line of readFileSync(0, "utf-8").split("\n")) {
    const [, localSha, remoteRef] = line.trim().split(/\s+/);
    const tag = DEV_TAG.exec(remoteRef ?? "");
    if (!tag || !localSha || ZERO.test(localSha)) continue;
    const problem = devTagProblem(annotationOf(localSha));
    if (!problem) continue;
    console.error(`pre-push: ${tag[1]} ${problem}`);
    bad = 1;
  }
  process.exit(bad);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
