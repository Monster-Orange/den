import * as fs from "fs";
import * as path from "path";
import { createHash } from "crypto";
import { spawnSync } from "child_process";
import { ensureAgentSigningKey } from "../shared/agents/git-signing.js";

export const REVIEW_OK_NAMESPACE = "den-review-ok";
const REVIEW_KEYS_DIR = "review-keys";
const REPO_RE = /^[A-Za-z0-9._-]{1,100}\/[A-Za-z0-9._-]{1,100}$/;
const AGENT_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const SHA_RE = /^[0-9a-f]{40}$/;

export interface ReviewOkAudit {
  agent: string;
  repo?: string;
  pr?: number;
  summary: string;
  refused?: true;
  reason?: string;
}

export interface ReviewOkDeps {
  stateDir: string;
  agentOf: (id: string) => { name: string; role?: string } | null;
  projectExists: (project: string) => boolean;
  projectRepos: (project: string) => string[];
  gh: (
    args: string[],
    stdin?: string,
  ) => Promise<{ code: number; stdout: string; stderr: string }>;
  audit: (e: ReviewOkAudit) => void;
}

export interface ReviewOkAnswer {
  status: number;
  body: Record<string, unknown>;
}

export const signedText = (
  repo: string,
  pr: number,
  base: string,
  head: string,
): string => `${repo}#${pr} ${base} ${head}\n`;

export function reviewerKey(
  stateDir: string,
  agent: string,
): { signingKey: string; publicKey: string; fingerprint: string } {
  if (!AGENT_RE.test(agent)) throw new Error("not a usable agent id");
  const k = ensureAgentSigningKey(path.join(stateDir, REVIEW_KEYS_DIR, agent));
  const pub = fs
    .readFileSync(`${k.signingKey}.pub`, "utf8")
    .trim()
    .split(/\s+/);
  const f = spawnSync("ssh-keygen", ["-l", "-f", `${k.signingKey}.pub`], {
    encoding: "utf8",
    timeout: 20_000,
  });
  const fingerprint = /\bSHA256:\S+/.exec(f.stdout ?? "")?.[0] ?? "";
  return {
    signingKey: k.signingKey,
    publicKey: `${pub[0]} ${pub[1]}`,
    fingerprint,
  };
}

export function signOk(keyFile: string, text: string): string {
  const r = spawnSync(
    "ssh-keygen",
    ["-Y", "sign", "-f", keyFile, "-n", REVIEW_OK_NAMESPACE],
    { input: text, encoding: "utf8", timeout: 20_000 },
  );
  if (r.error || r.status !== 0)
    throw new Error(
      `ssh-keygen could not sign: ${(r.stderr || r.error?.message || `exit ${r.status}`).trim()}`,
    );
  return r.stdout.trim();
}

export const okCommentBody = (head: string, signature: string): string =>
  `Reviewer OK: ${head}\n\n${signature}\n`;

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" ? (v as Record<string, unknown>) : {};

export function sshSignatureFingerprint(armored: string): string | null {
  const m =
    /-----BEGIN SSH SIGNATURE-----\s*([A-Za-z0-9+/=\s]+?)\s*-----END SSH SIGNATURE-----/.exec(
      armored,
    );
  if (!m) return null;
  const buf = Buffer.from(m[1].replace(/\s+/g, ""), "base64");
  if (buf.length < 14 || buf.subarray(0, 6).toString() !== "SSHSIG")
    return null;
  const len = buf.readUInt32BE(10);
  const blob = buf.subarray(14, 14 + len);
  if (blob.length !== len) return null;
  return `SHA256:${createHash("sha256").update(blob).digest("base64").replace(/=+$/, "")}`;
}

const COMMIT_PAGES = 5;

async function commitSignerKeys(
  d: ReviewOkDeps,
  repo: string,
  pr: number,
): Promise<Set<string> | string> {
  const keys = new Set<string>();
  for (let page = 1; page <= COMMIT_PAGES; page++) {
    const r = await d.gh([
      "api",
      `repos/${repo}/pulls/${pr}/commits?per_page=100&page=${page}`,
    ]);
    if (r.code !== 0) return r.stderr.trim().slice(0, 300) || "GitHub refused";
    let rows: unknown;
    try {
      rows = JSON.parse(r.stdout);
    } catch {
      return "GitHub's answer was not JSON";
    }
    if (!Array.isArray(rows)) return "GitHub's answer was not a list";
    for (const row of rows) {
      const sig = obj(obj(obj(row).commit).verification).signature;
      const fp = typeof sig === "string" ? sshSignatureFingerprint(sig) : null;
      if (fp) keys.add(fp);
    }
    if (rows.length < 100) return keys;
  }
  return "the pull request has more commits than Den reads";
}

interface PullAt {
  head: string;
  full: string;
  base: string;
}

async function readPull(
  d: ReviewOkDeps,
  repo: string,
  pr: number,
  seen: string,
): Promise<PullAt | { status: number; code: string; error: string }> {
  const no = (status: number, code: string, error: string) => ({
    status,
    code,
    error,
  });
  const got = await d.gh(["api", `repos/${repo}/pulls/${pr}`]);
  if (got.code !== 0)
    return no(502, "review_ok_github", got.stderr.trim().slice(0, 300));
  let pull: Record<string, unknown>;
  try {
    pull = obj(JSON.parse(got.stdout));
  } catch {
    return no(502, "review_ok_github", "GitHub's answer was not JSON");
  }
  const head = String(obj(pull.head).sha ?? "").toLowerCase();
  const full = String(obj(obj(pull.base).repo).full_name ?? repo);
  const base = String(obj(pull.base).ref ?? "");
  if (pull.state !== "open")
    return no(409, "review_ok_state", `${repo}#${pr} is not open`);
  if (!SHA_RE.test(head))
    return no(502, "review_ok_github", "GitHub gave no head sha");
  if (!/^\S+$/.test(base))
    return no(502, "review_ok_github", "GitHub gave no base branch");
  if (seen !== head)
    return no(
      409,
      "review_ok_head",
      `the pull request's head is now ${head}, not ${seen}; review that one`,
    );
  return { head, full, base };
}

export async function runReviewOk(
  d: ReviewOkDeps,
  who: { agent: string; workspace: string },
  b: Record<string, unknown>,
): Promise<ReviewOkAnswer> {
  const repo = typeof b.repo === "string" ? b.repo.trim() : "";
  const pr = typeof b.pr === "number" ? b.pr : 0;
  const seen = typeof b.head === "string" ? b.head.trim().toLowerCase() : "";
  const refuse = (
    status: number,
    code: string,
    error: string,
  ): ReviewOkAnswer => {
    d.audit({
      agent: who.agent,
      ...(repo ? { repo } : {}),
      ...(pr ? { pr } : {}),
      summary: `refused an OK${repo ? ` on ${repo}#${pr}` : ""}`,
      refused: true,
      reason: error.slice(0, 300),
    });
    return { status, body: { ok: false, code, error } };
  };

  if (!REPO_RE.test(repo) || !Number.isInteger(pr) || pr < 1)
    return refuse(
      400,
      "review_ok_input",
      "give repo (owner/name) and pr (the pull request's number)",
    );
  if (!SHA_RE.test(seen))
    return refuse(
      400,
      "review_ok_input",
      "give head, the full 40-hex sha you reviewed: an OK is for one head",
    );
  const me = d.agentOf(who.agent);
  if (!me) return refuse(403, "review_ok_agent", "Den has no such agent");
  if (
    !d.projectExists(who.workspace) ||
    !d
      .projectRepos(who.workspace)
      .some((r) => r.toLowerCase() === repo.toLowerCase())
  )
    return refuse(
      403,
      "review_ok_scope",
      `${repo} is not one of project ${who.workspace}'s repos; nothing was posted`,
    );

  const at = await readPull(d, repo, pr, seen);
  if ("code" in at) return refuse(at.status, at.code, at.error);
  const { head, full, base } = at;

  let key: ReturnType<typeof reviewerKey>;
  try {
    key = reviewerKey(d.stateDir, who.agent);
  } catch (e) {
    return refuse(500, "review_ok_sign", (e as Error).message);
  }
  const signers = await commitSignerKeys(d, repo, pr);
  if (typeof signers === "string")
    return refuse(502, "review_ok_github", signers);
  if (signers.has(key.fingerprint))
    return refuse(
      403,
      "review_ok_author",
      `your key ${key.fingerprint} signed a commit in ${repo}#${pr}, so Den won't sign an OK with it on that pull request. Nothing was posted.`,
    );
  let signature: string;
  try {
    signature = signOk(key.signingKey, signedText(full, pr, base, head));
  } catch (e) {
    return refuse(500, "review_ok_sign", (e as Error).message);
  }
  const post = await d.gh(
    ["api", `repos/${repo}/issues/${pr}/comments`, "--input", "-"],
    JSON.stringify({ body: okCommentBody(head, signature) }),
  );
  if (post.code !== 0)
    return refuse(502, "review_ok_github", post.stderr.trim().slice(0, 300));
  let url: string | undefined;
  try {
    const u = obj(JSON.parse(post.stdout)).html_url;
    url = typeof u === "string" ? u : undefined;
  } catch {
    url = undefined;
  }
  d.audit({
    agent: who.agent,
    repo,
    pr,
    summary: `signed an OK on ${repo}#${pr} at ${head.slice(0, 8)}`,
  });
  return {
    status: 200,
    body: {
      ok: true,
      repo,
      pr,
      head,
      fingerprint: key.fingerprint,
      publicKey: key.publicKey,
      signerLine: `${who.agent} namespaces="${REVIEW_OK_NAMESPACE}" ${key.publicKey}`,
      ...(url ? { url } : {}),
    },
  };
}
