#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const OK_LINE = /^Reviewer OK: ([0-9a-f]{40})$/;
const FULL_SHA = /^[0-9a-f]{40}$/;

export function okSha(body) {
  const first = String(body ?? "").split("\n")[0].replace(/\r$/, "");
  const m = OK_LINE.exec(first);
  return m ? m[1] : null;
}

export function reviewOk(body, head) {
  const sha = okSha(body);
  return sha !== null && FULL_SHA.test(String(head ?? "")) && sha === head;
}

const VERSION_FILES = new Set([
  "package.json",
  "package-lock.json",
  "examples/distribution/package.json",
]);
const VERSION_LINE = /^[+-]( {2}| {6})"version": "[^"]*",?$/;
const LOCK_ROOT_LAST_LINE = 12;

export function versionOnlyDiff(files) {
  if (!Array.isArray(files) || files.length === 0) return false;
  return files.every((f) => {
    if (!f || !VERSION_FILES.has(f.filename) || typeof f.patch !== "string") return false;
    let oldLine = 0;
    let changed = 0;
    for (const line of f.patch.split("\n")) {
      const h = /^@@ -(\d+)(?:,\d+)? \+\d+(?:,\d+)? @@/.exec(line);
      if (h) {
        oldLine = Number(h[1]);
        continue;
      }
      if (line.startsWith("-") || line.startsWith("+")) {
        const m = VERSION_LINE.exec(line);
        if (!m) return false;
        if (f.filename === "package-lock.json" && oldLine > LOCK_ROOT_LAST_LINE) return false;
        if (f.filename !== "package-lock.json" && m[1].length !== 2) return false;
        changed++;
      }
      if (!line.startsWith("+")) oldLine++;
    }
    return changed > 0;
  });
}

const CONTEXT = "review-ok";

function setStatus(repo, sha, state, description) {
  execFileSync(
    "gh",
    ["api", `repos/${repo}/statuses/${sha}`, "-f", `state=${state}`, "-f", `context=${CONTEXT}`, "-f", `description=${description}`],
    { stdio: "inherit" },
  );
}

function main() {
  const { REPO, PR_NUMBER, COMMENT_BODY, EVENT } = process.env;
  if (EVENT === "workflow_run") {
    const head = execFileSync("gh", ["api", `repos/${REPO}/pulls/${PR_NUMBER}`, "--jq", ".head.sha"], {
      encoding: "utf-8",
    }).trim();
    const files = JSON.parse(
      execFileSync("gh", ["api", "--paginate", "--slurp", `repos/${REPO}/pulls/${PR_NUMBER}/files`], {
        encoding: "utf-8",
        maxBuffer: 64 * 1024 * 1024,
      }),
    ).flat();
    if (versionOnlyDiff(files)) setStatus(REPO, head, "success", "only the version fields change");
    return;
  }
  const head = execFileSync("gh", ["api", `repos/${REPO}/pulls/${PR_NUMBER}`, "--jq", ".head.sha"], {
    encoding: "utf-8",
  }).trim();
  if (reviewOk(COMMENT_BODY, head)) setStatus(REPO, head, "success", "reviewer OK names this head");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
