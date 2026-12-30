#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ZERO = /^0+$/;
const DEV_TAG = /^refs\/tags\/(v.+-dev\..+)$/;
const FULL_MARKER = /^scope: full[ \t]*$/m;
const ITEMS_LIKE = /^\s*items\s*[:=]/i;
const ITEMS_LINE = /^items:[ \t]*(\d+(?:[ \t,]+\d+)*)[ \t]*$/;
const FORM = "items: 2886, 2307";

export function tagItems(annotation) {
  const line = annotation.split("\n").find((l) => ITEMS_LIKE.test(l));
  if (line === undefined) return { items: [] };
  const m = ITEMS_LINE.exec(line);
  if (!m)
    return {
      error: `has an items line the release scripts can't read: '${line.trim().slice(0, 120)}' (write it at the start of the line as '${FORM}')`,
    };
  return { items: [...new Set(m[1].match(/\d+/g))] };
}

export function devTagProblem(annotation) {
  const { items, error } = tagItems(annotation);
  if (error) return error;
  if (items.length || FULL_MARKER.test(annotation)) return null;
  return `has no items line: add a line '${FORM}' at the start of the line, or a line 'scope: full' to run the whole release bed on purpose`;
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
