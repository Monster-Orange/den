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

function withoutVersion(filename, text) {
  const doc = JSON.parse(text);
  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) return null;
  delete doc.version;
  if (filename === "package-lock.json") {
    const root = doc.packages?.[""];
    if (root && typeof root === "object") delete root.version;
  }
  return doc;
}

function sameJson(a, b) {
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return a === b;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.hasOwn(b, k) && sameJson(a[k], b[k]));
}

export function versionOnlyDiff(entries) {
  if (!Array.isArray(entries) || entries.length === 0) return false;
  const names = entries.map((e) => e?.filename);
  if (new Set(names).size !== names.length) return false;
  return entries.every((e) => {
    if (!e || !VERSION_FILES.has(e.filename) || e.status !== "modified") return false;
    if (typeof e.base !== "string" || typeof e.head !== "string") return false;
    try {
      const base = withoutVersion(e.filename, e.base);
      const head = withoutVersion(e.filename, e.head);
      return base !== null && head !== null && e.base !== e.head && sameJson(base, head);
    } catch {
      return false;
    }
  });
}

const CONTEXT = "review-ok";

function gh(args) {
  return execFileSync("gh", ["api", ...args], { encoding: "utf-8", maxBuffer: 64 * 1024 * 1024 });
}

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
    const pr = JSON.parse(gh([`repos/${REPO}/pulls/${PR_NUMBER}`]));
    if (pr.head.repo?.full_name !== REPO) return;
    const files = JSON.parse(gh(["--paginate", "--slurp", `repos/${REPO}/pulls/${PR_NUMBER}/files`])).flat();
    const entries = files.map((f) => {
      const read = (ref) => {
        try {
          return gh(["-H", "Accept: application/vnd.github.raw", `repos/${REPO}/contents/${f.filename}?ref=${ref}`]);
        } catch {
          return null;
        }
      };
      const wanted = VERSION_FILES.has(f.filename) && f.status === "modified";
      return {
        filename: f.filename,
        status: f.status,
        base: wanted ? read(pr.base.sha) : null,
        head: wanted ? read(pr.head.sha) : null,
      };
    });
    if (pr.head.sha === head && versionOnlyDiff(entries)) {
      setStatus(REPO, head, "success", "only the version fields change");
    }
    return;
  }
  const head = execFileSync("gh", ["api", `repos/${REPO}/pulls/${PR_NUMBER}`, "--jq", ".head.sha"], {
    encoding: "utf-8",
  }).trim();
  if (reviewOk(COMMENT_BODY, head)) setStatus(REPO, head, "success", "reviewer OK names this head");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
