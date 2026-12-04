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

const CONTEXT = "review-ok";

function setStatus(repo, sha, state, description) {
  execFileSync(
    "gh",
    ["api", `repos/${repo}/statuses/${sha}`, "-f", `state=${state}`, "-f", `context=${CONTEXT}`, "-f", `description=${description}`],
    { stdio: "inherit" },
  );
}

function main() {
  const { REPO, EVENT, PR_NUMBER, HEAD_SHA, COMMENT_BODY } = process.env;
  if (EVENT === "pull_request_target") {
    setStatus(REPO, HEAD_SHA, "pending", "waiting for a reviewer OK naming this head");
    return;
  }
  const head = execFileSync("gh", ["api", `repos/${REPO}/pulls/${PR_NUMBER}`, "--jq", ".head.sha"], {
    encoding: "utf-8",
  }).trim();
  if (reviewOk(COMMENT_BODY, head)) setStatus(REPO, head, "success", "reviewer OK names this head");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
