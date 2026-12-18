import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { spawnSync } from "child_process";
import {
  REVIEW_OK_NAMESPACE,
  runReviewOk,
  signedText,
  type ReviewOkDeps,
} from "../../../src/github/review-ok.js";
import { reviewOkNamesHead } from "../../../src/coach/steps.js";
import {
  agentSigningKeyDir,
  ensureAgentSigningKey,
} from "../../../src/shared/agents/git-signing.js";

const REPO = "Acme/widgets";
const HEAD = "a".repeat(40);
const OTHER = "b".repeat(40);
const dirs: string[] = [];

afterEach(() => {
  for (const d of dirs.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

interface Posted {
  repo: string;
  pr: number;
  body: string;
}

function rig(
  o: {
    role?: string;
    state?: string;
    head?: string;
    repos?: string[];
    agents?: Record<string, string | undefined>;
    commitKeys?: string[];
  } = {},
) {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "den-rok-"));
  dirs.push(stateDir);
  const posted: Posted[] = [];
  const audits: Array<Record<string, unknown>> = [];
  const roles = o.agents ?? { "rev-1": "reviewer", "rev-2": "reviewer" };
  const d: ReviewOkDeps = {
    stateDir,
    agentOf: (id) =>
      id in roles
        ? { name: id, ...(roles[id] ? { role: roles[id] } : {}) }
        : null,
    projectExists: () => true,
    projectRepos: () => o.repos ?? [REPO],
    gh: async (args, stdin) => {
      const a = args.join(" ");
      if (/^api repos\/.+\/pulls\/\d+$/.test(a))
        return {
          code: 0,
          stderr: "",
          stdout: JSON.stringify({
            state: o.state ?? "open",
            head: { sha: o.head ?? HEAD },
            base: { repo: { full_name: REPO } },
          }),
        };
      const m = /^api repos\/(.+)\/issues\/(\d+)\/comments/.exec(a);
      if (m) {
        const body = JSON.parse(stdin ?? "{}").body as string;
        posted.push({ repo: m[1], pr: Number(m[2]), body });
        return {
          code: 0,
          stderr: "",
          stdout: JSON.stringify({ html_url: "https://example.test/c/1" }),
        };
      }
      return { code: 1, stderr: `unexpected ${a}`, stdout: "" };
    },
    audit: (e) => audits.push(e as unknown as Record<string, unknown>),
  };
  return { d, stateDir, posted, audits };
}

const as = (agent: string) => ({ agent, workspace: "den" });

function signersLine(answer: { body: Record<string, unknown> }, id: string) {
  return `${id} namespaces="${REVIEW_OK_NAMESPACE}" ${answer.body.publicKey as string}\n`;
}

function verify(
  signers: string,
  principal: string,
  text: string,
  body: string,
  dir: string,
) {
  const sigStart = body.indexOf("-----BEGIN SSH SIGNATURE-----");
  const sig = path.join(dir, "ok.sig");
  fs.writeFileSync(sig, body.slice(sigStart));
  const file = path.join(dir, "signers");
  fs.writeFileSync(file, signers);
  return spawnSync(
    "ssh-keygen",
    [
      "-Y",
      "verify",
      "-f",
      file,
      "-I",
      principal,
      "-n",
      REVIEW_OK_NAMESPACE,
      "-s",
      sig,
    ],
    { input: text, encoding: "utf8" },
  ).status;
}

describe("issue 2307 (b): Den's review tool signs and posts the OK", () => {
  it("signs exactly '<owner/repo>#<pr> <head sha>' and a newline", () => {
    expect(signedText(REPO, 7, HEAD)).toBe(`${REPO}#7 ${HEAD}\n`);
  });

  it("posts line 1 'Reviewer OK: <sha>' then the armored signature, which ssh-keygen verifies", async () => {
    const t = rig();
    const a = await runReviewOk(t.d, as("rev-1"), { repo: REPO, pr: 7 });
    expect(a.status).toBe(200);
    expect(t.posted).toHaveLength(1);
    expect(t.posted[0]).toMatchObject({ repo: REPO, pr: 7 });
    const lines = t.posted[0].body.split("\n");
    expect(lines[0]).toBe(`Reviewer OK: ${HEAD}`);
    expect(lines.some((l) => l === "-----BEGIN SSH SIGNATURE-----")).toBe(true);
    expect(lines.some((l) => l === "-----END SSH SIGNATURE-----")).toBe(true);
    const ok = verify(
      signersLine(a, "rev-1"),
      "rev-1",
      signedText(REPO, 7, HEAD),
      t.posted[0].body,
      t.stateDir,
    );
    expect(ok).toBe(0);
  });

  it("a signature for one pull request or head does not verify for another", async () => {
    const t = rig();
    const a = await runReviewOk(t.d, as("rev-1"), { repo: REPO, pr: 7 });
    const signers = signersLine(a, "rev-1");
    const body = t.posted[0].body;
    expect(
      verify(signers, "rev-1", signedText(REPO, 8, HEAD), body, t.stateDir),
    ).not.toBe(0);
    expect(
      verify(signers, "rev-1", signedText(REPO, 7, OTHER), body, t.stateDir),
    ).not.toBe(0);
    expect(
      verify(
        signers,
        "rev-1",
        signedText("Acme/other", 7, HEAD),
        body,
        t.stateDir,
      ),
    ).not.toBe(0);
  });

  it("two reviewer agents get two different keys, each verifying only as itself", async () => {
    const t = rig();
    const a1 = await runReviewOk(t.d, as("rev-1"), { repo: REPO, pr: 7 });
    const a2 = await runReviewOk(t.d, as("rev-2"), { repo: REPO, pr: 7 });
    expect(a1.body.publicKey).not.toBe(a2.body.publicKey);
    expect(a1.body.fingerprint).not.toBe(a2.body.fingerprint);
    const both = signersLine(a1, "rev-1") + signersLine(a2, "rev-2");
    const text = signedText(REPO, 7, HEAD);
    expect(verify(both, "rev-1", text, t.posted[0].body, t.stateDir)).toBe(0);
    expect(verify(both, "rev-2", text, t.posted[1].body, t.stateDir)).toBe(0);
    expect(verify(both, "rev-2", text, t.posted[0].body, t.stateDir)).not.toBe(
      0,
    );
  });

  it("keeps the same key for the same reviewer across calls", async () => {
    const t = rig();
    const a1 = await runReviewOk(t.d, as("rev-1"), { repo: REPO, pr: 7 });
    const a2 = await runReviewOk(t.d, as("rev-1"), { repo: REPO, pr: 8 });
    expect(a2.body.publicKey).toBe(a1.body.publicKey);
  });

  it("never uses the key the agents sign commits with", async () => {
    const t = rig();
    const worker = ensureAgentSigningKey(t.stateDir);
    expect(fs.existsSync(agentSigningKeyDir(t.stateDir))).toBe(true);
    const workerPub = fs
      .readFileSync(`${worker.signingKey}.pub`, "utf8")
      .trim()
      .split(/\s+/)[1];
    const a = await runReviewOk(t.d, as("rev-1"), { repo: REPO, pr: 7 });
    expect(String(a.body.publicKey)).not.toContain(workerPub);
  });

  it("refuses an agent that is not a reviewer, and posts nothing", async () => {
    const t = rig({ agents: { "w-1": "engineer", "w-2": undefined } });
    for (const id of ["w-1", "w-2"]) {
      const a = await runReviewOk(t.d, as(id), { repo: REPO, pr: 7 });
      expect(a.status).toBe(403);
      expect(a.body.code).toBe("review_ok_role");
    }
    expect(t.posted).toHaveLength(0);
  });

  it("refuses an unknown agent, a repo outside its project, and bad input", async () => {
    const t = rig({ repos: ["Acme/other"] });
    expect(
      (await runReviewOk(t.d, as("nobody"), { repo: REPO, pr: 7 })).body.code,
    ).toBe("review_ok_agent");
    expect(
      (await runReviewOk(t.d, as("rev-1"), { repo: REPO, pr: 7 })).body.code,
    ).toBe("review_ok_scope");
    expect(
      (await runReviewOk(t.d, as("rev-1"), { repo: "nope", pr: 7 })).body.code,
    ).toBe("review_ok_input");
    expect(
      (await runReviewOk(t.d, as("rev-1"), { repo: REPO, pr: 0 })).body.code,
    ).toBe("review_ok_input");
    expect(t.posted).toHaveLength(0);
  });

  it("refuses a closed pull request and a head that has moved on", async () => {
    const closed = rig({ state: "closed" });
    expect(
      (await runReviewOk(closed.d, as("rev-1"), { repo: REPO, pr: 7 })).body
        .code,
    ).toBe("review_ok_state");
    const moved = rig({ head: OTHER });
    const a = await runReviewOk(moved.d, as("rev-1"), {
      repo: REPO,
      pr: 7,
      head: HEAD,
    });
    expect(a.body.code).toBe("review_ok_head");
    expect(moved.posted).toHaveLength(0);
    expect(closed.posted).toHaveLength(0);
  });

  it("audits every call, refused or not", async () => {
    const t = rig({ agents: { "w-1": "engineer", "rev-1": "reviewer" } });
    await runReviewOk(t.d, as("w-1"), { repo: REPO, pr: 7 });
    await runReviewOk(t.d, as("rev-1"), { repo: REPO, pr: 7 });
    expect(t.audits.map((e) => e.refused === true)).toEqual([true, false]);
  });

  it("Coach still reads line 1 of a signed OK comment", async () => {
    const t = rig();
    await runReviewOk(t.d, as("rev-1"), { repo: REPO, pr: 7 });
    expect(reviewOkNamesHead(t.posted[0].body, HEAD)).toBe(true);
    expect(reviewOkNamesHead(t.posted[0].body, OTHER)).toBe(false);
  });
});
