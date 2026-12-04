import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as path from "path";

const SCRIPT = path.join(process.cwd(), "scripts", "review-ok.mjs");
const HEAD = "a".repeat(40);
const OLD = "b".repeat(40);

function decide(body: string, head: string): { ok: boolean; sha: string | null } {
  const r = spawnSync(
    "node",
    [
      "--input-type=module",
      "-e",
      `const m = await import(${JSON.stringify(SCRIPT)}); process.stdout.write(JSON.stringify({ ok: m.reviewOk(process.env.B, process.env.H), sha: m.okSha(process.env.B) }));`,
    ],
    { encoding: "utf-8", env: { ...process.env, B: body, H: head } },
  );
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout) as { ok: boolean; sha: string | null };
}

describe("review-ok parser", () => {
  it("accepts an OK whose first line names the current head", () => {
    expect(decide(`Reviewer OK: ${HEAD}`, HEAD).ok).toBe(true);
    expect(decide(`Reviewer OK: ${HEAD}\nlooks fine`, HEAD).ok).toBe(true);
    expect(decide(`Reviewer OK: ${HEAD}\r\nlooks fine`, HEAD).ok).toBe(true);
  });

  it("sets nothing for an older head", () => {
    expect(decide(`Reviewer OK: ${OLD}`, HEAD).ok).toBe(false);
  });

  it("sets nothing for a short sha or a malformed line", () => {
    expect(decide(`Reviewer OK: ${HEAD.slice(0, 7)}`, HEAD).ok).toBe(false);
    expect(decide(`Reviewer OK: ${HEAD}x`, HEAD).ok).toBe(false);
    expect(decide(`Reviewer OK:  ${HEAD}`, HEAD).ok).toBe(false);
    expect(decide(`reviewer ok: ${HEAD}`, HEAD).ok).toBe(false);
    expect(decide(`Reviewer OK: ${HEAD.toUpperCase()}`, HEAD).ok).toBe(false);
  });

  it("reads only the first line", () => {
    expect(decide(`hello\nReviewer OK: ${HEAD}`, HEAD).ok).toBe(false);
    expect(decide(``, HEAD).ok).toBe(false);
  });

  it("never matches when the head is not a full sha", () => {
    expect(decide(`Reviewer OK: ${HEAD}`, HEAD.slice(0, 7)).ok).toBe(false);
  });
});
