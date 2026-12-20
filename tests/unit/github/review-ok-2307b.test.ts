import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { spawnSync } from "child_process";
import {
  REVIEW_OK_NAMESPACE,
  reviewerKey,
  runReviewOk,
  signedText,
  type ReviewOkDeps,
} from "../../../src/github/review-ok.js";
import { handleReviewOkRoute } from "../../../src/github/review-ok-routes.js";
import { reviewOkNamesHead } from "../../../src/coach/steps.js";
import {
  agentSigningKeyDir,
  ensureAgentSigningKey,
} from "../../../src/shared/agents/git-signing.js";

const REPO = "Acme/widgets";
const HEAD = "a".repeat(40);
const OTHER = "b".repeat(40);
const BASE = "next/queue";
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
    commitSigs?: string[];
    commitsFail?: true;
    base?: string | null;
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
            base: {
              repo: { full_name: REPO },
              ...(o.base === null ? {} : { ref: o.base ?? BASE }),
            },
          }),
        };
      if (/^api repos\/.+\/pulls\/\d+\/commits/.test(a))
        return {
          code: o.commitsFail ? 1 : 0,
          stderr: o.commitsFail ? "boom" : "",
          stdout: JSON.stringify(
            (o.commitSigs ?? ["not a signature"]).map((signature) => ({
              commit: { verification: { signature } },
            })),
          ),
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

function commitSignature(stateDir: string, agent: string): string {
  const k = reviewerKey(stateDir, agent);
  const r = spawnSync(
    "ssh-keygen",
    ["-Y", "sign", "-f", k.signingKey, "-n", "git"],
    {
      timeout: 90_000,
      killSignal: "SIGKILL",
      input: "a commit",
      encoding: "utf8",
    },
  );
  return r.stdout.trim();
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
    { timeout: 90_000, killSignal: "SIGKILL", input: text, encoding: "utf8" },
  ).status;
}

describe("issue 2307 (b): Den's review tool signs and posts the OK", () => {
  it("signs exactly '<owner/repo>#<pr> <base branch> <head sha>' and a newline", () => {
    expect(signedText(REPO, 7, BASE, HEAD)).toBe(`${REPO}#7 ${BASE} ${HEAD}\n`);
  });

  it("posts line 1 'Reviewer OK: <sha>' then the armored signature, which ssh-keygen verifies", async () => {
    const t = rig();
    const a = await runReviewOk(t.d, as("rev-1"), {
      repo: REPO,
      pr: 7,
      head: HEAD,
    });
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
      signedText(REPO, 7, BASE, HEAD),
      t.posted[0].body,
      t.stateDir,
    );
    expect(ok).toBe(0);
  });

  it("a signature for one pull request or head does not verify for another", async () => {
    const t = rig();
    const a = await runReviewOk(t.d, as("rev-1"), {
      repo: REPO,
      pr: 7,
      head: HEAD,
    });
    const signers = signersLine(a, "rev-1");
    const body = t.posted[0].body;
    expect(
      verify(
        signers,
        "rev-1",
        signedText(REPO, 8, BASE, HEAD),
        body,
        t.stateDir,
      ),
    ).not.toBe(0);
    expect(
      verify(
        signers,
        "rev-1",
        signedText(REPO, 7, BASE, OTHER),
        body,
        t.stateDir,
      ),
    ).not.toBe(0);
    expect(
      verify(
        signers,
        "rev-1",
        signedText("Acme/other", 7, BASE, HEAD),
        body,
        t.stateDir,
      ),
    ).not.toBe(0);
  });

  it("issue 3206: a signature made for one base branch does not verify for another", async () => {
    const t = rig({ base: "main" });
    const a = await runReviewOk(t.d, as("rev-1"), {
      repo: REPO,
      pr: 7,
      head: HEAD,
    });
    const signers = signersLine(a, "rev-1");
    const body = t.posted[0].body;
    const on = (base: string) =>
      verify(
        signers,
        "rev-1",
        signedText(REPO, 7, base, HEAD),
        body,
        t.stateDir,
      );
    expect(on("main")).toBe(0);
    expect(on(BASE)).not.toBe(0);
  });

  it("issue 3206: posts nothing when GitHub gives no base branch", async () => {
    const t = rig({ base: null });
    const a = await runReviewOk(t.d, as("rev-1"), {
      repo: REPO,
      pr: 7,
      head: HEAD,
    });
    expect(a.status).toBe(502);
    expect(a.body.code).toBe("review_ok_github");
    expect(t.posted).toHaveLength(0);
  });

  it("two reviewer agents get two different keys, each verifying only as itself", async () => {
    const t = rig();
    const a1 = await runReviewOk(t.d, as("rev-1"), {
      repo: REPO,
      pr: 7,
      head: HEAD,
    });
    const a2 = await runReviewOk(t.d, as("rev-2"), {
      repo: REPO,
      pr: 7,
      head: HEAD,
    });
    expect(a1.body.publicKey).not.toBe(a2.body.publicKey);
    expect(a1.body.fingerprint).not.toBe(a2.body.fingerprint);
    const both = signersLine(a1, "rev-1") + signersLine(a2, "rev-2");
    const text = signedText(REPO, 7, BASE, HEAD);
    expect(verify(both, "rev-1", text, t.posted[0].body, t.stateDir)).toBe(0);
    expect(verify(both, "rev-2", text, t.posted[1].body, t.stateDir)).toBe(0);
    expect(verify(both, "rev-2", text, t.posted[0].body, t.stateDir)).not.toBe(
      0,
    );
  });

  it("keeps the same key for the same reviewer across calls", async () => {
    const t = rig();
    const a1 = await runReviewOk(t.d, as("rev-1"), {
      repo: REPO,
      pr: 7,
      head: HEAD,
    });
    const a2 = await runReviewOk(t.d, as("rev-1"), {
      repo: REPO,
      pr: 8,
      head: HEAD,
    });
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
    const a = await runReviewOk(t.d, as("rev-1"), {
      repo: REPO,
      pr: 7,
      head: HEAD,
    });
    expect(String(a.body.publicKey)).not.toContain(workerPub);
  });

  it("an agent whose key signed no commit in the pull request can sign", async () => {
    const t = rig({ commitSigs: [] });
    const other = rig();
    const foreign = commitSignature(other.stateDir, "someone-else");
    const t2 = rig({ commitSigs: [foreign, "not a signature"] });
    for (const x of [t, t2]) {
      const a = await runReviewOk(x.d, as("rev-1"), {
        repo: REPO,
        pr: 7,
        head: HEAD,
      });
      expect(a.status).toBe(200);
      expect(x.posted).toHaveLength(1);
    }
  });

  it("refuses an agent whose own key signed a commit in the pull request, with a plain error", async () => {
    const t = rig();
    const mine = commitSignature(t.stateDir, "rev-1");
    const own = rig({ commitSigs: [mine] });
    fs.cpSync(
      path.join(t.stateDir, "review-keys"),
      path.join(own.stateDir, "review-keys"),
      { recursive: true },
    );
    const a = await runReviewOk(own.d, as("rev-1"), {
      repo: REPO,
      pr: 7,
      head: HEAD,
    });
    expect(a.status).toBe(403);
    expect(a.body.code).toBe("review_ok_author");
    expect(own.posted).toHaveLength(0);
    const b = await runReviewOk(own.d, as("rev-2"), {
      repo: REPO,
      pr: 7,
      head: HEAD,
    });
    expect(b.status).toBe(200);
  });

  it("refuses when the pull request's commits can't be read", async () => {
    const t = rig({ commitsFail: true });
    const a = await runReviewOk(t.d, as("rev-1"), {
      repo: REPO,
      pr: 7,
      head: HEAD,
    });
    expect(a.status).toBe(502);
    expect(t.posted).toHaveLength(0);
  });

  it("refuses an unknown agent, a repo outside its project, and bad input", async () => {
    const t = rig({ repos: ["Acme/other"] });
    expect(
      (await runReviewOk(t.d, as("nobody"), { repo: REPO, pr: 7, head: HEAD }))
        .body.code,
    ).toBe("review_ok_agent");
    expect(
      (await runReviewOk(t.d, as("rev-1"), { repo: REPO, pr: 7, head: HEAD }))
        .body.code,
    ).toBe("review_ok_scope");
    expect(
      (await runReviewOk(t.d, as("rev-1"), { repo: "nope", pr: 7, head: HEAD }))
        .body.code,
    ).toBe("review_ok_input");
    expect(
      (await runReviewOk(t.d, as("rev-1"), { repo: REPO, pr: 0, head: HEAD }))
        .body.code,
    ).toBe("review_ok_input");
    expect(t.posted).toHaveLength(0);
  });

  it("an OK is for one head: no head, or a short one, is refused and nothing is posted", async () => {
    const t = rig();
    for (const head of [undefined, "", "abc123", HEAD.toUpperCase().slice(1)]) {
      const a = await runReviewOk(t.d, as("rev-1"), {
        repo: REPO,
        pr: 7,
        head,
      });
      expect(a.body.code).toBe("review_ok_input");
    }
    expect(t.posted).toHaveLength(0);
  });

  it("the route refuses a call with no agent token, and anything but POST", async () => {
    const path = "/api/agents/self/review-ok";
    const t = rig();
    const send = async (method: string) => {
      const out: { status?: number; body?: string } = {};
      const res = {
        writeHead: (s: number) => (out.status = s),
        end: (b: string) => (out.body = b),
      };
      const req = { method, headers: {} };
      const handled = await handleReviewOkRoute(
        req as never,
        res as never,
        path,
        t.d,
      );
      return {
        handled,
        status: out.status,
        code: JSON.parse(out.body ?? "{}").code,
      };
    };
    expect(await send("GET")).toEqual({
      handled: true,
      status: 405,
      code: "method",
    });
    expect(await send("POST")).toEqual({
      handled: true,
      status: 403,
      code: "agent_only",
    });
    expect(
      await handleReviewOkRoute(
        { method: "POST" } as never,
        {} as never,
        "/api/other",
        t.d,
      ),
    ).toBe(false);
  });

  it("refuses a closed pull request and a head that has moved on", async () => {
    const closed = rig({ state: "closed" });
    expect(
      (
        await runReviewOk(closed.d, as("rev-1"), {
          repo: REPO,
          pr: 7,
          head: HEAD,
        })
      ).body.code,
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
    const t = rig();
    await runReviewOk(t.d, as("rev-1"), { repo: "nope", pr: 7, head: HEAD });
    await runReviewOk(t.d, as("rev-1"), { repo: REPO, pr: 7, head: HEAD });
    expect(t.audits.map((e) => e.refused === true)).toEqual([true, false]);
  });

  it("Coach still reads line 1 of a signed OK comment", async () => {
    const t = rig();
    await runReviewOk(t.d, as("rev-1"), { repo: REPO, pr: 7, head: HEAD });
    expect(reviewOkNamesHead(t.posted[0].body, HEAD)).toBe(true);
    expect(reviewOkNamesHead(t.posted[0].body, OTHER)).toBe(false);
  });
});
