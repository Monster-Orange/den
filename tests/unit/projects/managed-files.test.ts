import { describe, expect, it, jest } from "@jest/globals";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  MANAGED_FILES,
  backfill,
  checkRepo,
  managedText,
  staleFixes,
  syncRepo,
  type ManagedDeps,
  type OpenPrAsk,
} from "../../../src/projects/managed-files/managed-files";
import {
  dailyFindings,
  managedDoctorRow,
} from "../../../src/projects/managed-files/managed-checks";
import type { GhResponse } from "../../../src/github/watch/gh-http";

const CLOSE = "close-on-merge.yml";
const REF = "pr-issue-ref.yml";
const NOW = Date.parse("2026-12-04T12:00:00Z");
const day = (n: number) => new Date(NOW - n * 86_400_000).toISOString();
const root = path.resolve(__dirname, "../../..");

type Repo = {
  default?: string;
  queue?: boolean;
  files?: Record<string, Record<string, string>>;
  pushedAt?: string;
  openPrs?: { number: number; head: string }[];
  closed?: { number: number; body: string; mergedAt: string | null }[];
  issues?: Record<number, { state: string; pull_request?: object }>;
  hasScript?: boolean;
};

const ok = (body: unknown): GhResponse => ({ status: 200, headers: {}, body });
const none: GhResponse = { status: 404, headers: {}, body: null };

function fake(repos: Record<string, Repo>) {
  const opened: OpenPrAsk[] = [];
  const calls: string[] = [];
  const deps: ManagedDeps = {
    get: async (p) => {
      calls.push(p);
      const m = /^repos\/([^/]+\/[^/?]+)(?:\/(.*))?$/.exec(p);
      const r = m && repos[m[1]];
      if (!m || !r) return none;
      const rest = m[2] ?? "";
      if (rest === "")
        return ok({
          default_branch: r.default ?? "main",
          pushed_at: r.pushedAt ?? day(1),
        });
      if (rest.startsWith("branches/")) {
        return decodeURIComponent(rest.slice(9)) === "next/queue" && r.queue
          ? ok({ name: "next/queue" })
          : none;
      }
      if (rest.startsWith("contents/")) {
        const [file, ref] = rest.slice(9).split("?ref=");
        if (file === "scripts/pr-issue-ref.mjs")
          return r.hasScript ? ok({ content: "" }) : none;
        const text =
          r.files?.[decodeURIComponent(ref)]?.[
            file.replace(".github/workflows/", "")
          ];
        return text === undefined
          ? none
          : ok({
              encoding: "base64",
              content: Buffer.from(text).toString("base64"),
            });
      }
      if (rest.startsWith("pulls?state=open"))
        return ok(
          (r.openPrs ?? []).map((o) => ({
            number: o.number,
            head: { ref: o.head },
          })),
        );
      if (rest.startsWith("pulls?state=closed"))
        return ok(
          (r.closed ?? []).map((c) => ({
            number: c.number,
            body: c.body,
            merged_at: c.mergedAt,
          })),
        );
      const i = /^issues\/(\d+)$/.exec(rest);
      if (i) {
        const x = r.issues?.[Number(i[1])];
        return x ? ok(x) : none;
      }
      return none;
    },
    mayCall: () => true,
    noteAnswer: () => {},
    openPr: async (a) => {
      opened.push(a);
      return { ok: true, number: 100 + opened.length, url: "u" };
    },
    now: () => NOW,
  };
  return { deps, opened, calls };
}

const have = (branch: string, close = managedText(CLOSE)) => ({
  [branch]: { [CLOSE]: close, [REF]: managedText(REF) },
});

describe("issue 2284: Den keeps one copy of each managed file", () => {
  it("Den's own close-on-merge workflow is the packaged copy", () => {
    expect(
      fs.readFileSync(
        path.join(root, ".github/workflows/close-on-merge.yml"),
        "utf8",
      ),
    ).toBe(managedText(CLOSE));
  });

  it("the packaged copies are the catalogue's two files", () => {
    expect(MANAGED_FILES.map((f) => f.source)).toEqual([CLOSE, REF]);
    expect(MANAGED_FILES.map((f) => f.path)).toEqual([
      ".github/workflows/close-on-merge.yml",
      ".github/workflows/pr-issue-ref.yml",
    ]);
  });
});

describe("issue 2284: a repo without the files gets one PR", () => {
  it("opens one PR, to its queue branch, with both files", async () => {
    const f = fake({ "o/a": { queue: true } });
    const r = await syncRepo("o/a", f.deps);
    expect(r.code).toBe("opened");
    expect(f.opened).toHaveLength(1);
    expect(f.opened[0].base).toBe("next/queue");
    expect(f.opened[0].files.map((x) => x.path).sort()).toEqual(
      MANAGED_FILES.map((x) => x.path).sort(),
    );
  });

  it("a repo with no queue branch gets the PR to its default branch", async () => {
    const f = fake({ "o/b": { default: "trunk" } });
    await syncRepo("o/b", f.deps);
    expect(f.opened.map((o) => o.base)).toEqual(["trunk"]);
  });

  it("a second run opens none while the first PR is open", async () => {
    const f = fake({
      "o/a": {
        queue: true,
        openPrs: [{ number: 7, head: "den/managed-files" }],
      },
    });
    const r = await syncRepo("o/a", f.deps);
    expect(r).toMatchObject({ code: "open-pr", pr: 7 });
    expect(f.opened).toHaveLength(0);
  });

  it("a current repo gets none", async () => {
    const f = fake({ "o/a": { files: have("main") } });
    expect((await syncRepo("o/a", f.deps)).code).toBe("current");
    expect(f.opened).toHaveLength(0);
  });

  it("a changed copy gets an update PR with only the changed file", async () => {
    const f = fake({ "o/a": { files: have("main", "name: old\n") } });
    const r = await syncRepo("o/a", f.deps);
    expect(r.code).toBe("opened");
    expect(f.opened[0].files.map((x) => x.path)).toEqual([
      ".github/workflows/close-on-merge.yml",
    ]);
  });

  it("a repo that has Den's own issue-ref script needs no second file", async () => {
    const f = fake({
      "o/den": {
        files: { main: { [CLOSE]: managedText(CLOSE) } },
        hasScript: true,
      },
    });
    expect((await syncRepo("o/den", f.deps)).code).toBe("current");
  });

  it("the default branch alone is off: no PR, waits for the train", async () => {
    const f = fake({
      "o/q": { queue: true, files: have("next/queue") },
    });
    const r = await syncRepo("o/q", f.deps);
    expect(r.code).toBe("pending-train");
    expect(f.opened).toHaveLength(0);
  });

  it("pauses without calling GitHub when the watcher's pause is on", async () => {
    const f = fake({ "o/a": {} });
    f.deps.mayCall = () => false;
    expect((await syncRepo("o/a", f.deps)).code).toBe("paused");
    expect(f.calls).toHaveLength(0);
  });

  it("an unreadable repo is an error row, not a PR", async () => {
    const f = fake({});
    expect((await syncRepo("o/gone", f.deps)).code).toBe("error");
    expect(f.opened).toHaveLength(0);
  });
});

describe("issue 2284: the backfill", () => {
  it("one PR per repo, a pause between repos, idle repos skipped and listed", async () => {
    const f = fake({
      "o/a": {},
      "o/b": { queue: true },
      "o/idle": { pushedAt: day(120) },
      "o/done": { files: have("main") },
    });
    const sleep = jest.fn(async (_ms: number) => {});
    const rows = await backfill(["o/a", "o/b", "o/idle", "o/done"], f.deps, {
      sleep,
      pauseMs: 5000,
      idleDays: 90,
    });
    expect(rows.map((r) => [r.repo, r.code])).toEqual([
      ["o/a", "opened"],
      ["o/b", "opened"],
      ["o/idle", "idle"],
      ["o/done", "current"],
    ]);
    expect(f.opened).toHaveLength(2);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(sleep).toHaveBeenCalledWith(5000);
  });

  it("a repo is listed once even when two projects share it", async () => {
    const f = fake({ "o/a": {} });
    const rows = await backfill(["o/a", "o/a"], f.deps, {
      sleep: async () => {},
      pauseMs: 0,
      idleDays: 90,
    });
    expect(rows).toHaveLength(1);
    expect(f.opened).toHaveLength(1);
  });

  it("stops at the pause: the rest are paused rows", async () => {
    const f = fake({ "o/a": {}, "o/b": {} });
    f.deps.mayCall = () => f.opened.length === 0;
    const rows = await backfill(["o/a", "o/b"], f.deps, {
      sleep: async () => {},
      pauseMs: 0,
      idleDays: 90,
    });
    expect(rows.map((r) => r.code)).toEqual(["opened", "paused"]);
  });
});

describe("issue 2284: Doctor and the daily check", () => {
  const merged = (n: number, body: string, at = day(2)) => ({
    number: n,
    body,
    mergedAt: at,
  });

  it("lists a merged PR's still-open Fixes issue", async () => {
    const f = fake({
      "o/a": {
        files: have("main"),
        closed: [
          merged(10, "Fixes #5\n\nRefs #6"),
          merged(11, "Closes #7"),
          merged(12, "Fixes #8", day(30)),
          { number: 13, body: "Fixes #9", mergedAt: null },
        ],
        issues: {
          5: { state: "open" },
          6: { state: "open" },
          7: { state: "closed" },
          8: { state: "open" },
          9: { state: "open" },
        },
      },
    });
    expect(await staleFixes("o/a", f.deps)).toEqual([
      { repo: "o/a", pr: 10, issue: 5 },
    ]);
  });

  it("a pull request named by Fixes is not an open issue", async () => {
    const f = fake({
      "o/a": {
        closed: [merged(10, "Fixes #5")],
        issues: { 5: { state: "open", pull_request: {} } },
      },
    });
    expect(await staleFixes("o/a", f.deps)).toEqual([]);
  });

  it("the Doctor row counts both kinds per project and warns", async () => {
    const f = fake({
      "o/a": {
        closed: [merged(10, "Fixes #5")],
        issues: { 5: { state: "open" } },
      },
      "o/b": { files: have("main") },
    });
    const row = await managedDoctorRow("proj", ["o/a", "o/b"], f.deps);
    expect(row.check.status).toBe("warn");
    expect(row.counts).toEqual({ missing: 1, stale: 1 });
    expect(row.lines.join("\n")).toContain("o/a");
    expect(row.lines.join("\n")).not.toContain("o/b");
  });

  it("the Doctor row is ok when nothing is off", async () => {
    const f = fake({ "o/b": { files: have("main") } });
    const row = await managedDoctorRow("proj", ["o/b"], f.deps);
    expect(row.check.status).toBe("ok");
    expect(row.counts).toEqual({ missing: 0, stale: 0 });
  });

  it("the daily check rings once per finding, and not again", async () => {
    const f = fake({
      "o/a": {
        closed: [merged(10, "Fixes #5")],
        issues: { 5: { state: "open" } },
      },
    });
    const rung: string[] = [];
    const seen = new Set<string>();
    const ring = (k: string) => {
      if (seen.has(k)) return false;
      seen.add(k);
      rung.push(k);
      return true;
    };
    const first = await dailyFindings(["o/a"], f.deps, ring);
    expect(first).toEqual({ missing: 1, stale: 1, rung: 2 });
    const second = await dailyFindings(["o/a"], f.deps, ring);
    expect(second).toEqual({ missing: 1, stale: 1, rung: 0 });
    expect(rung).toHaveLength(2);
  });

  it("checkRepo says which branch and which file is off", async () => {
    const f = fake({
      "o/a": { queue: true, files: have("next/queue", "name: old\n") },
    });
    const c = await checkRepo("o/a", f.deps);
    expect(c.queueBranch).toBe("next/queue");
    expect(c.problems).toEqual([
      { branch: "next/queue", path: MANAGED_FILES[0].path, state: "old" },
      { branch: "main", path: MANAGED_FILES[0].path, state: "missing" },
      { branch: "main", path: MANAGED_FILES[1].path, state: "missing" },
    ]);
  });
});

import {
  joinTick,
  dailyTick,
} from "../../../src/projects/managed-files/managed-run";
import { readManagedCounts } from "../../../src/projects/managed-files/managed-counts";
import { managedFilesDoctor } from "../../../src/projects/managed-files/managed-doctor";
import * as os from "node:os";

describe("issue 2284: a repo joining, a Den update, and the daily check", () => {
  const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "mf-2284-"));
  const sleep = async () => {};

  it("a repo that joins later gets one PR, once", async () => {
    const f = fake({ "o/a": { files: have("main") }, "o/new": {} });
    const dir = tmp();
    await joinTick({
      stateDir: dir,
      repos: () => ["o/a"],
      deps: f.deps,
      sleep,
    });
    expect(f.opened).toHaveLength(0);
    const r = await joinTick({
      stateDir: dir,
      repos: () => ["o/a", "o/new"],
      deps: f.deps,
      sleep,
    });
    expect(r.opened).toEqual(["o/new"]);
    const again = await joinTick({
      stateDir: dir,
      repos: () => ["o/a", "o/new"],
      deps: f.deps,
      sleep,
    });
    expect(again.opened).toEqual([]);
    expect(f.opened.map((o) => o.repo)).toEqual(["o/new"]);
  });

  it("after a Den update changes a copy, every seen repo is checked", async () => {
    const repos: Record<string, Repo> = { "o/a": { files: have("main") } };
    const f = fake(repos);
    const dir = tmp();
    await joinTick({
      stateDir: dir,
      repos: () => ["o/a"],
      deps: f.deps,
      hash: "v1",
      sleep,
    });
    expect(f.opened).toHaveLength(0);
    repos["o/a"].files = have("main", "name: old\n");
    const r = await joinTick({
      stateDir: dir,
      repos: () => ["o/a"],
      deps: f.deps,
      hash: "v2",
      sleep,
    });
    expect(r.opened).toEqual(["o/a"]);
  });

  it("the daily check writes counts, Doctor and the Coach read them, once a day", async () => {
    const f = fake({
      "o/a": {
        closed: [{ number: 10, body: "Fixes #5", mergedAt: day(2) }],
        issues: { 5: { state: "open" } },
      },
    });
    const dir = tmp();
    const added: string[] = [];
    const bell = {
      add: (n: { subject: string }) => (added.push(n.subject), null),
    };
    const d = {
      stateDir: dir,
      projects: () => ({ p: ["o/a"] }),
      deps: f.deps,
      bell: () => bell as never,
      now: () => NOW,
    };
    expect(await dailyTick(d)).toBe(true);
    expect(readManagedCounts(dir)).toMatchObject({ missing: 1, stale: 1 });
    expect(added.sort()).toEqual([
      "record:managed-files:o/a",
      "record:stale-fix:o/a#5",
    ]);
    expect(await dailyTick(d)).toBe(false);
    const doc = managedFilesDoctor(dir);
    expect(doc.checks.map((c) => [c.id, c.status])).toEqual([
      ["managed-files:p", "warn"],
    ]);
  });
});

import { execFileSync } from "node:child_process";
import * as yaml from "yaml";
import { openPrViaClone } from "../../../src/projects/managed-files/managed-run";

describe("issue 2284: review fixes", () => {
  const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "mf-2284r-"));
  const sleep = async () => {};

  it("a repo whose PR fails is checked once a day; the others are not re-checked", async () => {
    const f = fake({
      "o/bad": { files: have("main", "name: old\n") },
      "o/good": { files: have("main", "name: old\n") },
    });
    const real = f.deps.openPr;
    f.deps.openPr = async (a) =>
      a.repo === "o/bad" ? { ok: false, error: "x" } : real(a);
    const dir = tmp();
    const repos = () => ["o/bad", "o/good"];
    let t = NOW;
    const tick = (hash: string) =>
      joinTick({
        stateDir: dir,
        repos,
        deps: f.deps,
        hash,
        sleep,
        now: () => t,
      });
    await tick("v1");
    await tick("v2");
    const after = f.calls.filter((c) => c.startsWith("repos/o/bad")).length;
    const goodAfter = f.calls.filter((c) =>
      c.startsWith("repos/o/good"),
    ).length;
    for (let i = 0; i < 30; i++) {
      t += 3_600_000 + 1;
      await tick("v2");
    }
    const badCalls =
      f.calls.filter((c) => c.startsWith("repos/o/bad")).length - after;
    expect(badCalls).toBeGreaterThan(0);
    expect(badCalls).toBeLessThanOrEqual(10);
    expect(f.calls.filter((c) => c.startsWith("repos/o/good")).length).toBe(
      goodAfter,
    );
    expect(managedFilesDoctor(dir).lines.join("\n")).toContain("o/bad");
  });

  it("a bot's pull request with no issue passes; a person's fails", async () => {
    const text = yaml.parse(managedText(REF)).jobs["issue-ref"].steps[0].with
      .script as string;
    const run = async (type: string, body: string) => {
      const failed: string[] = [];
      const fn = new Function(
        "context",
        "core",
        `return (async () => { ${text} })();`,
      );
      await fn(
        {
          payload: {
            pull_request: { body, user: { type }, head: { ref: "feat/x" } },
          },
        },
        { setFailed: (m: string) => failed.push(m) },
      );
      return failed.length;
    };
    expect(await run("Bot", "")).toBe(0);
    expect(await run("User", "")).toBe(1);
    expect(await run("User", "Refs #4")).toBe(0);
  });

  it("opening the PR leaves no local branch in the person's clone", async () => {
    const root = tmp();
    const sh = (cwd: string, ...a: string[]) =>
      execFileSync("git", a, {
        timeout: 90_000,
        killSignal: "SIGKILL",
        cwd,
        encoding: "utf8",
      });
    const bare = path.join(root, "remote.git");
    const clone = path.join(root, "clone");
    sh(root, "init", "-q", "--bare", "-b", "main", bare);
    sh(root, "clone", "-q", bare, clone);
    sh(clone, "config", "user.email", "t@t.invalid");
    sh(clone, "config", "user.name", "t");
    sh(clone, "config", "commit.gpgsign", "false");
    fs.writeFileSync(path.join(clone, "a.txt"), "a");
    sh(clone, "add", "a.txt");
    sh(clone, "commit", "-q", "-m", "a");
    sh(clone, "push", "-q", "origin", "main");
    const gh = (async () => ({
      code: 0,
      stdout: "https://github.com/o/r/pull/9\n",
      stderr: "",
    })) as never;
    const key = path.join(root, "k");
    execFileSync(
      "ssh-keygen",
      ["-q", "-t", "ed25519", "-N", "", "-C", "t", "-f", key],
      { timeout: 90_000, killSignal: "SIGKILL" },
    );
    const who = () => ({
      name: "n",
      email: "n@noreply.invalid",
      signingKey: key,
    });
    const r = await openPrViaClone(
      () => clone,
      gh,
      who,
    )({
      repo: "o/r",
      base: "main",
      branch: "den/managed-files",
      title: "t",
      body: "b",
      files: [{ path: ".github/workflows/x.yml", text: "x" }],
    });
    expect(r).toMatchObject({ ok: true, number: 9 });
    expect(sh(clone, "branch", "--list", "den/managed-files*").trim()).toBe("");
    expect(sh(bare, "branch", "--list", "den/managed-files*").trim()).not.toBe(
      "",
    );
    expect(sh(bare, "log", "-1", "--format=%s", "main").trim()).toBe("a");
  });
});
