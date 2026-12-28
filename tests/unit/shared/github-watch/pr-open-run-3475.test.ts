import { describe, expect, it } from "@jest/globals";
import { GithubWatcher } from "../../../../src/github/watch/watcher.js";
import { githubWatchSettings } from "../../../../src/github/watch/settings.js";
import { FakeGithub } from "./fake-github.js";

const A = "acme/north";
const SHA = "a1".repeat(20);

function rig() {
  let t = Date.parse("2030-01-01T12:00:00Z");
  const sent: string[] = [];
  const gh = new FakeGithub(() => t);
  gh.pr(A, 7, SHA);
  const w = new GithubWatcher({
    get: gh.get,
    settings: () => ({ ...githubWatchSettings({}), intervalSeconds: 60 }),
    relay: async (d) => {
      sent.push(d.text ?? "");
      return true;
    },
    now: () => t,
  });
  const run = (
    id: number,
    wf: number,
    status: string,
    conclusion: string | null,
    attempt = 1,
  ) =>
    gh.run(A, {
      id,
      name: `wf-${wf}`,
      status,
      conclusion,
      head_sha: SHA,
      check_suite_id: id,
      workflow_id: wf,
      event: "pull_request",
      created_at: "2030-01-01T11:00:00Z",
      run_attempt: attempt,
    });
  const check = (
    id: number,
    name: string,
    suite: number,
    status = "completed",
    conclusion: string | null = "success",
  ) => gh.check(A, SHA, { id, name, status, conclusion, suite });
  const rounds = async (n: number) => {
    for (let i = 0; i < n; i++) {
      t = Math.max(t, w.nextAt);
      await w.tick();
      await w.deliver();
    }
  };
  const start = async () => {
    const r = await w.create({
      agent: "p",
      project: "north",
      repo: A,
      pr: 7,
      allowedRepos: [A],
    });
    if (!r.ok) throw new Error("not created");
  };
  return { sent, run, check, rounds, start };
}

const words = (l: string[]) => l.join(" ").split(/[^\w.-]+/);

describe("issue 3462: a run that was still open when Den read it is read again", () => {
  it("every job passed, the run is open at the first read, then ends cancelled", async () => {
    const r = rig();
    r.check(1, "lint", 61);
    r.run(61, 70, "in_progress", null);
    await r.start();
    await r.rounds(1);
    r.run(61, 70, "completed", "cancelled");
    await r.rounds(8);
    expect(words(r.sent)).toContain("cancelled");
    expect(words(r.sent)).not.toContain("All");
  });

  it("runs read early to place a shared check name, one still open, then cancelled", async () => {
    const r = rig();
    r.check(1, "lint", 61);
    r.check(2, "lint", 62);
    r.check(3, "tests", 61, "in_progress", null);
    r.run(61, 70, "in_progress", null);
    r.run(62, 71, "completed", "success");
    await r.start();
    await r.rounds(4);
    r.check(3, "tests", 61);
    r.run(61, 70, "completed", "cancelled");
    await r.rounds(8);
    expect(words(r.sent)).toContain("cancelled");
    expect(words(r.sent)).not.toContain("All");
  });

  it("a failed run read early, re-run and passed while another run is open, is not named", async () => {
    const r = rig();
    r.check(1, "lint", 61, "completed", "failure");
    r.check(3, "tests", 62, "in_progress", null);
    r.run(61, 70, "completed", "failure");
    r.run(62, 71, "in_progress", null);
    await r.start();
    await r.rounds(4);
    r.check(1, "lint", 61);
    r.run(61, 70, "completed", "success", 2);
    r.check(3, "tests", 62);
    r.run(62, 71, "completed", "success");
    await r.rounds(8);
    expect(words(r.sent)).toContain("All");
    expect(words(r.sent)).not.toContain("failure");
  });
});
