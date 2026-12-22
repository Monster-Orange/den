import { afterAll, describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const SCRIPT = path.join(process.cwd(), "scripts", "review-ok.mjs");
const REPO = "Monster-Orange/den";
const PR = 2307;
const HEAD = "a".repeat(40);
const OTHER_HEAD = "b".repeat(40);
const BASE = "next/queue";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "review-ok-signed-"));

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

interface Key {
  file: string;
  pub: string;
}

function key(name: string): Key {
  const file = path.join(dir, name);
  const r = spawnSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", file], { timeout: 90_000, killSignal: "SIGKILL" });
  if (r.status !== 0) throw new Error(String(r.stderr));
  return { file, pub: fs.readFileSync(`${file}.pub`, "utf-8").trim().split(" ").slice(0, 2).join(" ") };
}

function sign(k: Key, namespace: string, text: string): string {
  const r = spawnSync("ssh-keygen", ["-Y", "sign", "-q", "-f", k.file, "-n", namespace], {
    timeout: 90_000, killSignal: "SIGKILL",
    input: text,
    encoding: "utf-8",
  });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
}

const text = (head = HEAD, pr = PR, repo = REPO, base = BASE): string => `${repo}#${pr} ${base} ${head}\n`;

function ok(k: Key, over = text(), head = HEAD, namespace = "den-review-ok"): string {
  return `Reviewer OK: ${head}\n\n${sign(k, namespace, over)}`;
}

function call(fn: string, args: unknown): any {
  const r = spawnSync(
    "node",
    [
      "--input-type=module",
      "-e",
      `const m = await import(${JSON.stringify(SCRIPT)}); process.stdout.write(JSON.stringify(m[process.env.FN](...JSON.parse(process.env.ARGS))));`,
    ],
    { timeout: 90_000, killSignal: "SIGKILL", encoding: "utf-8", env: { ...process.env, FN: fn, ARGS: JSON.stringify(args) } },
  );
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout);
}

const alice = key("alice");
const bob = key("bob");
const mallory = key("mallory");
const author = key("author");

const allowed = (...rows: [string, Key][]): string =>
  rows.map(([id, k]) => `${id} namespaces="den-review-ok" ${k.pub}`).join("\n") + "\n";

const SIGNERS = allowed(["den-reviewer-a", alice], ["den-reviewer-b", bob]);

const verify = (body: string, over: Record<string, unknown> = {}): any =>
  call("verifyOk", [
    { body, repo: REPO, pr: PR, base: BASE, head: HEAD, signers: SIGNERS, commitSignatures: [], ...over },
  ]);

describe("review-ok: the signed text and the comment", () => {
  it("signs exactly <owner/repo>#<pr> <base branch> <head sha> and a newline", () => {
    expect(call("signedText", [REPO, PR, BASE, HEAD])).toBe(`${REPO}#${PR} ${BASE} ${HEAD}\n`);
  });

  it("reads the sha from line one and the armored signature after it", () => {
    const body = ok(alice);
    const got = call("parseOkComment", [body]);
    expect(got.sha).toBe(HEAD);
    expect(got.signature.startsWith("-----BEGIN SSH SIGNATURE-----")).toBe(true);
    expect(got.signature.endsWith("-----END SSH SIGNATURE-----")).toBe(true);
  });

  it("finds no signature in a plain Reviewer OK line", () => {
    expect(call("parseOkComment", [`Reviewer OK: ${HEAD}`]).signature).toBeNull();
  });
});

describe("review-ok: a signed OK", () => {
  it("sets nothing for the right first line and no signature", () => {
    expect(verify(`Reviewer OK: ${HEAD}`)).toMatchObject({ ok: false, code: "no_signature" });
  });

  it("sets nothing for a key that is not in the reviewer signers file", () => {
    expect(verify(ok(mallory))).toMatchObject({ ok: false, code: "not_listed" });
  });

  it("sets nothing for a valid signature over another PR number", () => {
    expect(verify(ok(alice, text(HEAD, 9999)))).toMatchObject({ ok: false, code: "not_listed" });
  });

  it("sets nothing for a valid signature over another head", () => {
    expect(verify(ok(alice, text(OTHER_HEAD), HEAD))).toMatchObject({ ok: false, code: "not_listed" });
  });

  it("issue 3206: a signature made for one base branch does not verify for another", () => {
    const body = ok(alice);
    expect(verify(body)).toMatchObject({ ok: true });
    expect(verify(body, { base: "main" })).toMatchObject({ ok: false, code: "not_listed" });
  });

  it("issue 3206: sets nothing for a signature over the text without the base branch", () => {
    expect(verify(ok(alice, `${REPO}#${PR} ${HEAD}\n`))).toMatchObject({ ok: false, code: "not_listed" });
  });

  it.each([undefined, "", "a b", "main\n"])("issue 3206: sets nothing when the base branch is %j", (base) => {
    expect(verify(ok(alice), { base })).toMatchObject({ ok: false, code: "no_base" });
  });

  it("sets nothing for a valid signature over another repository", () => {
    expect(verify(ok(alice, text(HEAD, PR, "Monster-Orange/other")))).toMatchObject({
      ok: false,
    });
  });

  it("sets nothing when the first line names an older head", () => {
    expect(verify(ok(alice, text(OTHER_HEAD), OTHER_HEAD))).toMatchObject({
      ok: false,
      code: "head_mismatch",
    });
  });

  it("sets nothing for a signature made in another namespace", () => {
    expect(verify(ok(alice, text(), HEAD, "git"))).toMatchObject({ ok: false });
  });

  it("accepts a valid signature from a listed key and names the reviewer id", () => {
    expect(verify(ok(alice))).toMatchObject({ ok: true, id: "den-reviewer-a" });
  });

  it("is verifiable with plain ssh-keygen -Y verify against the signers file", () => {
    const body = ok(bob);
    const signers = path.join(dir, "plain.allowed_signers");
    const sig = path.join(dir, "plain.sig");
    fs.writeFileSync(signers, SIGNERS);
    fs.writeFileSync(sig, call("parseOkComment", [body]).signature + "\n");
    const r = spawnSync(
      "ssh-keygen",
      ["-Y", "verify", "-f", signers, "-I", "den-reviewer-b", "-n", "den-review-ok", "-s", sig],
      { timeout: 90_000, killSignal: "SIGKILL", input: text(), encoding: "utf-8" },
    );
    expect(r.status).toBe(0);
  });
});

describe("review-ok: the author's key", () => {
  const sigFor = (k: Key): { signature: string; payload: string } => {
    const payload = "tree 4b825dc642cb6eb9a060e54bf8d69288fbee4904\nauthor x\n\nmessage\n";
    return { payload, signature: sign(k, "git", payload) };
  };

  it("reads the key fingerprint out of a commit signature", () => {
    const fps = call("commitFingerprints", [[sigFor(author)]]);
    expect(fps).toHaveLength(1);
    expect(fps[0]).toMatch(/^SHA256:/);
  });

  it("ignores a commit that has no signature", () => {
    expect(call("commitFingerprints", [[{ signature: null, payload: "x" }]])).toEqual([]);
  });

  it("refuses an OK signed by a key that signed one of the commits", () => {
    const allow = allowed(["den-reviewer-a", alice], ["author-worker", author]);
    const got = verify(ok(author), {
      signers: allow,
      commitSignatures: [sigFor(alice), sigFor(author)],
    });
    expect(got).toMatchObject({ ok: false, code: "commit_signer" });
  });

  it("accepts a listed reviewer whose key signed none of the commits", () => {
    expect(verify(ok(alice), { commitSignatures: [sigFor(author)] })).toMatchObject({
      ok: true,
    });
  });
});

describe("review-ok: the signers file fails closed", () => {
  const bad = (line: string, code: string): void => {
    expect(call("parseSigners", [`${line}\n`])).toMatchObject({ ok: false, code });
  };

  it("accepts a plain file of listed reviewers", () => {
    const got = call("parseSigners", [SIGNERS]);
    expect(got.ok).toBe(true);
    expect(got.reviewers.map((r: { id: string }) => r.id)).toEqual([
      "den-reviewer-a",
      "den-reviewer-b",
    ]);
  });

  it("refuses a principal with a star, a question mark or a bang", () => {
    bad(`rev-* namespaces="den-review-ok" ${mallory.pub}`, "pattern");
    bad(`rev-? namespaces="den-review-ok" ${mallory.pub}`, "pattern");
    bad(`!rev namespaces="den-review-ok" ${mallory.pub}`, "pattern");
  });

  it("refuses @cert-authority and @revoked lines", () => {
    bad(`@cert-authority den-reviewer-a ${mallory.pub}`, "marker");
    bad(`@revoked den-reviewer-a ${mallory.pub}`, "marker");
  });

  it("refuses a principal that is already listed", () => {
    bad(`den-reviewer-a namespaces="den-review-ok" ${bob.pub}\nden-reviewer-a namespaces="den-review-ok" ${alice.pub}`, "duplicate");
  });

  it("refuses a line that is not limited to the den-review-ok namespace", () => {
    bad(`den-reviewer-a ${alice.pub}`, "namespace");
  });

  it("does not let a wildcard line verify as a listed reviewer", () => {
    const wild = `rev-* namespaces="den-review-ok" ${mallory.pub}\n`;
    expect(verify(ok(mallory), { signers: wild })).toMatchObject({ ok: false, code: "bad_signers" });
  });

  it("refuses the whole file, so a good line beside a bad one verifies nothing", () => {
    const mixed = `${SIGNERS}rev-* namespaces="den-review-ok" ${mallory.pub}\n`;
    expect(verify(ok(alice), { signers: mixed })).toMatchObject({ ok: false, code: "bad_signers" });
  });
});

describe("review-ok: counting reviewers", () => {
  const count = (bodies: string[], over: Record<string, unknown> = {}): any =>
    call("countedReviewers", [
      { comments: bodies, repo: REPO, pr: PR, base: BASE, head: HEAD, signers: SIGNERS, commitSignatures: [], ...over },
    ]);

  it("reads every comment, so a later unrelated one cannot hide a valid OK", () => {
    const got = count([ok(alice), "thanks, merging soon", `Reviewer OK: ${HEAD}`]);
    expect(got.ids).toEqual(["den-reviewer-a"]);
  });

  it("counts two OKs from two different listed keys as two reviewers", () => {
    expect(count([ok(alice), ok(bob)]).ids.sort()).toEqual(["den-reviewer-a", "den-reviewer-b"]);
  });

  it("counts two OKs from one key as one", () => {
    expect(count([ok(alice), ok(alice)]).ids).toEqual(["den-reviewer-a"]);
  });

  it("counts nothing from an OK that named an older head", () => {
    const old = ok(alice, text(OTHER_HEAD), OTHER_HEAD);
    expect(count([old]).ids).toEqual([]);
  });

  it("counts nothing when the signers file is refused", () => {
    expect(count([ok(alice)], { signers: `rev-* ${alice.pub}\n` }).ids).toEqual([]);
  });
});

describe("review-ok: the merge step checks the signed comment itself", () => {
  const merge = (bodies: string[], required: number): any =>
    call("mergeCheck", [
      { comments: bodies, repo: REPO, pr: PR, base: BASE, head: HEAD, signers: SIGNERS, commitSignatures: [] },
      required,
    ]);

  it("passes with one listed reviewer when one is required", () => {
    expect(merge([ok(alice)], 1)).toMatchObject({ ok: true, ids: ["den-reviewer-a"] });
  });

  it("fails when only a plain unsigned OK line is there", () => {
    expect(merge([`Reviewer OK: ${HEAD}`], 1)).toMatchObject({ ok: false, ids: [] });
  });

  it("fails with two OKs from one key when two reviewers are required", () => {
    expect(merge([ok(alice), ok(alice)], 2)).toMatchObject({ ok: false, required: 2 });
  });

  it("passes with two different listed keys when two are required", () => {
    expect(merge([ok(alice), ok(bob)], 2).ok).toBe(true);
  });
});

describe("review-ok: where the signers file is read", () => {
  const BASE_SHA = "c".repeat(40);
  const asked: string[] = [];

  function collected(baseFile: string, headFile: string): any {
    const script = `
      const m = await import(${JSON.stringify(SCRIPT)});
      const files = JSON.parse(process.env.FILES);
      const asked = [];
      const api = (args) => {
        const last = args[args.length - 1];
        asked.push(last);
        if (last.includes("/contents/")) {
          const ref = last.split("?ref=")[1];
          return files[ref] ?? "";
        }
        if (last.includes("/pulls/") && last.endsWith("/commits")) return "[[]]";
        if (last.includes("/issues/")) return "[[]]";
        return JSON.stringify({ base: { sha: process.env.BASE_SHA, ref: "next/queue", repo: { full_name: process.env.REPO } }, head: { sha: process.env.HEAD } });
      };
      const got = m.collect(process.env.REPO, 7, api);
      process.stdout.write(JSON.stringify({ got, asked }));
    `;
    const r = spawnSync("node", ["--input-type=module", "-e", script], {
      timeout: 90_000, killSignal: "SIGKILL",
      encoding: "utf-8",
      env: {
        ...process.env,
        REPO,
        BASE_SHA,
        HEAD,
        FILES: JSON.stringify({ [BASE_SHA]: baseFile, [HEAD]: headFile }),
      },
    });
    if (r.status !== 0) throw new Error(r.stderr);
    const out = JSON.parse(r.stdout) as { got: unknown; asked: string[] };
    asked.splice(0, asked.length, ...out.asked);
    return out.got;
  }

  it("reads the signers file at the base sha, never at the head", () => {
    collected(SIGNERS, "");
    const reads = asked.filter((a) => a.includes("/contents/"));
    expect(reads).toHaveLength(1);
    expect(reads[0]).toContain(`ref=${BASE_SHA}`);
    expect(reads[0]).not.toContain(`ref=${HEAD}`);
  });

  it("issue 3206: takes the base branch from the pull request", () => {
    expect(collected(SIGNERS, "").base).toBe("next/queue");
  });

  it("does not list a key that only the head's signers file adds", () => {
    const got = collected("", SIGNERS);
    expect(got.signers).toBe("");
    expect(verify(ok(alice), { signers: got.signers })).toMatchObject({
      ok: false,
      code: "no_signers",
    });
  });
});

describe("review-ok: an empty signers file", () => {
  it("answers no_signers, not not_listed", () => {
    expect(verify(ok(alice), { signers: "" })).toMatchObject({ ok: false, code: "no_signers" });
    expect(verify(ok(alice), { signers: "# no keys yet\n" })).toMatchObject({
      ok: false,
      code: "no_signers",
    });
  });
});
