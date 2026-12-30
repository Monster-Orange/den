#!/usr/bin/env node
import { execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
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

const NAMESPACE = "den-review-ok";
const SIG_BLOCK = /-----BEGIN SSH SIGNATURE-----[\s\S]*?-----END SSH SIGNATURE-----/;
const KEY_LINE = /^(ssh-ed25519|ecdsa-sha2-nistp\d+|sk-ssh-ed25519@openssh\.com|ssh-rsa) [A-Za-z0-9+/=]+(?: .*)?$/;
const FINGERPRINT = /\b(SHA256:[A-Za-z0-9+/=]+)/;

export function signedText(repo, pr, base, head) {
  return `${repo}#${pr} ${base} ${head}\n`;
}

export function parseOkComment(body) {
  const text = String(body ?? "");
  const sha = okSha(text);
  if (sha === null) return { sha: null, signature: null };
  const block = SIG_BLOCK.exec(text.split("\n").slice(1).join("\n"));
  return { sha, signature: block ? block[0] : null };
}

export function parseSigners(text) {
  const reviewers = [];
  const ids = new Set();
  const keys = new Set();
  for (const raw of String(text ?? "").split("\n")) {
    const line = raw.replace(/\r$/, "").trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("@")) return { ok: false, code: "marker" };
    const m = /^(\S+)\s+(\S+)\s+(.+)$/.exec(line);
    if (!m) return { ok: false, code: "line" };
    const [, id, options, key] = m;
    if (/[*?!,]/.test(id)) return { ok: false, code: "pattern" };
    if (options !== `namespaces="${NAMESPACE}"`) return { ok: false, code: "namespace" };
    if (!KEY_LINE.test(key)) return { ok: false, code: "key" };
    const bare = key.split(" ").slice(0, 2).join(" ");
    if (ids.has(id) || keys.has(bare)) return { ok: false, code: "duplicate" };
    ids.add(id);
    keys.add(bare);
    reviewers.push({ id, key: bare });
  }
  return { ok: true, reviewers };
}

function withTmp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "review-ok-"));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function keygen(args, input) {
  return spawnSync("ssh-keygen", args, { input, encoding: "utf-8" });
}

function keyFingerprint(dir, key) {
  const file = path.join(dir, "key.pub");
  fs.writeFileSync(file, `${key}\n`);
  const r = keygen(["-lf", file]);
  return r.status === 0 ? (FINGERPRINT.exec(r.stdout)?.[1] ?? null) : null;
}

export function commitFingerprints(commits) {
  const out = [];
  for (const c of Array.isArray(commits) ? commits : []) {
    if (typeof c?.signature !== "string" || typeof c?.payload !== "string") continue;
    const fp = withTmp((dir) => {
      const sig = path.join(dir, "commit.sig");
      fs.writeFileSync(sig, `${c.signature.trim()}\n`);
      const r = keygen(["-Y", "check-novalidate", "-n", "git", "-s", sig], c.payload);
      return r.status === 0 ? (FINGERPRINT.exec(r.stdout)?.[1] ?? null) : null;
    });
    if (fp) out.push(fp);
  }
  return out;
}

export function verifyOk({ body, repo, pr, base, head, signers, commitSignatures }) {
  const { sha, signature } = parseOkComment(body);
  if (sha === null) return { ok: false, code: "no_ok_line" };
  if (!FULL_SHA.test(String(head ?? "")) || sha !== head) return { ok: false, code: "head_mismatch" };
  if (signature === null) return { ok: false, code: "no_signature" };
  if (typeof base !== "string" || !/^\S+$/.test(base)) return { ok: false, code: "no_base" };
  const file = parseSigners(signers);
  if (!file.ok) return { ok: false, code: "bad_signers", detail: file.code };
  if (file.reviewers.length === 0) return { ok: false, code: "no_signers" };
  const text = signedText(repo, pr, base, head);
  const commitKeys = new Set(commitFingerprints(commitSignatures));
  return withTmp((dir) => {
    const sig = path.join(dir, "ok.sig");
    fs.writeFileSync(sig, `${signature}\n`);
    for (const r of file.reviewers) {
      const allowed = path.join(dir, "allowed_signers");
      fs.writeFileSync(allowed, `${r.id} namespaces="${NAMESPACE}" ${r.key}\n`);
      const v = keygen(["-Y", "verify", "-f", allowed, "-I", r.id, "-n", NAMESPACE, "-s", sig], text);
      if (v.status !== 0) continue;
      const fingerprint = keyFingerprint(dir, r.key);
      if (fingerprint === null) return { ok: false, code: "not_listed" };
      if (commitKeys.has(fingerprint)) return { ok: false, code: "commit_signer", id: r.id, fingerprint };
      return { ok: true, id: r.id, fingerprint };
    }
    return { ok: false, code: "not_listed" };
  });
}

export function countedReviewers({ comments, repo, pr, base, head, signers, commitSignatures }) {
  const seen = new Map();
  for (const body of Array.isArray(comments) ? comments : []) {
    const v = verifyOk({ body, repo, pr, base, head, signers, commitSignatures });
    if (v.ok && !seen.has(v.fingerprint)) seen.set(v.fingerprint, v.id);
  }
  return { ids: [...seen.values()], fingerprints: [...seen.keys()] };
}

export function mergeCheck(input, required = 1) {
  const got = countedReviewers(input);
  return { ok: got.ids.length >= required, ids: got.ids, required };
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

function readFile(repo, ref, file, api) {
  try {
    return api(["-H", "Accept: application/vnd.github.raw", `repos/${repo}/contents/${file}?ref=${ref}`]);
  } catch {
    return "";
  }
}

export function collect(repo, prNumber, api = gh) {
  const pr = JSON.parse(api([`repos/${repo}/pulls/${prNumber}`]));
  const comments = JSON.parse(api(["--paginate", "--slurp", `repos/${repo}/issues/${prNumber}/comments`]))
    .flat()
    .map((c) => c.body);
  const commitSignatures = JSON.parse(api(["--paginate", "--slurp", `repos/${repo}/pulls/${prNumber}/commits`]))
    .flat()
    .map((c) => ({
      signature: c.commit?.verification?.signature ?? null,
      payload: c.commit?.verification?.payload ?? null,
    }));
  return {
    comments,
    commitSignatures,
    repo: pr.base.repo.full_name,
    pr: Number(prNumber),
    base: pr.base.ref,
    head: pr.head.sha,
    signers: readFile(repo, pr.base.sha, ".den/reviewers.allowed_signers", api),
  };
}

function main() {
  const { REPO, PR_NUMBER, EVENT } = process.env;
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
  const input = collect(REPO, PR_NUMBER);
  const got = mergeCheck(input, Number(process.env.REQUIRED || 1));
  if (EVENT === "merge_check") {
    process.stdout.write(`${JSON.stringify({ ...got, head: input.head })}\n`);
    process.exitCode = got.ok ? 0 : 1;
    return;
  }
  if (got.ok) setStatus(REPO, input.head, "success", `signed reviewer OK: ${got.ids.join(", ")}`.slice(0, 140));
}
