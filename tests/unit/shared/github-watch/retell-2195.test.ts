import { beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { GithubWatcher } from "../../../../src/github/watch/watcher.js";
import { WatchFollowUps } from "../../../../src/github/watch/follow-up.js";
import {
  githubWatchSettings,
  type GithubWatchSettings,
} from "../../../../src/github/watch/settings.js";
import type { Delivery } from "../../../../src/hub-link/hub-delivery.js";
import type { GhGet } from "../../../../src/github/watch/gh-http.js";
import { FakeGithub } from "./fake-github.js";

const A = "acme/north";
const SHA1 = "a1".repeat(20);
const SHA2 = "b2".repeat(20);
const MIN = 60_000;

let t = Date.parse("2030-01-01T12:00:00Z");
const now = () => t;
let gh: FakeGithub;
let sent: Delivery[];
let settings: GithubWatchSettings;
let files: Map<string, { mtimeMs: number; size: number }>;
let stuck: ((p: string) => number | null) | null;
let asked: string[];

const textOf = (d: Delivery) => JSON.stringify(d);

function pair() {
  const w = new GithubWatcher({
    get: (p) => gh.get(p),
    settings: () => settings,
    relay: async (dv) => {
      sent.push(dv);
      return true;
    },
    now,
  });
  const fget: GhGet = async (p) => {
    asked.push(p);
    const code = stuck?.(p) ?? null;
    return code === null
      ? gh.get(p)
      : {
          status: code,
          headers:
            code === 429
              ? { ...gh.headers(), "retry-after": "3600" }
              : gh.headers(),
          body: { message: "x" },
        };
  };
  const f = new WatchFollowUps({
    get: fget,
    mayCall: () => !w.paused(),
    noteAnswer: (r) => w.noteRate(r),
    relay: async (dv) => {
      sent.push(dv);
      return true;
    },
    watches: () => w.watches,
    retellMinutes: () => settings.retellMinutes,
    retellTries: () => settings.retellTries,
    intervalSeconds: () => settings.intervalSeconds,
    maxOpenHours: () => settings.maxOpenHours,
    now,
    stat: (p) => files.get(p) ?? null,
    readPath: (agent, file) =>
      file.startsWith("/den-state/") || file.includes(`/other-of-${agent}/`)
        ? null
        : file === "/beds/link.md"
          ? "/beds/real.md"
          : file,
  });
  return { w, f };
}

async function minutes(
  p: { w: GithubWatcher; f: WatchFollowUps },
  mins: number,
) {
  for (let i = 0; i < mins; i++) {
    t += MIN;
    await p.w.tick();
    await p.w.deliver();
    await p.f.tick();
  }
}

const passed = (sha: string) =>
  gh.check(A, sha, {
    id: 11,
    name: "lint",
    status: "completed",
    conclusion: "success",
    suite: 5,
  });

async function finishedWatch(agent = "den-lane-3") {
  const p = pair();
  const r = await p.w.create({
    agent,
    project: "north",
    repo: A,
    pr: 1,
    allowedRepos: [A],
  });
  expect(r.ok).toBe(true);
  passed(SHA1);
  await minutes(p, 2);
  const id = r.ok ? r.watch.id : "";
  const first = sent.find((d) => d.id.endsWith(`github-watch-${id}`));
  expect(first).toBeDefined();
  sent = [];
  return { ...p, id, first: first! };
}

const again = () => sent.filter((d) => d.id.endsWith("-again"));

beforeEach(() => {
  t = Date.parse("2030-01-01T12:00:00Z");
  gh = new FakeGithub(now);
  sent = [];
  files = new Map();
  stuck = null;
  asked = [];
  settings = { ...githubWatchSettings({}), intervalSeconds: 60 };
  gh.pr(A, 1, SHA1);
});

describe("issue 2195: a finished result that sits is told once more", () => {
  it("tells the same agent again after 15 minutes with no push or comment, once", async () => {
    const p = await finishedWatch();
    await minutes(p, 12);
    expect(again()).toHaveLength(0);
    await minutes(p, 4);
    expect(again()).toHaveLength(1);
    expect(again()[0].agent).toBe("den-lane-3");
    expect(again()[0].id).toMatch(new RegExp(`github-watch-${p.id}-again$`));
    const doneAt = p.w.watches.find((w) => w.id === p.id)!.doneAt!;
    const after = Date.parse(again()[0].createdAt) - doneAt;
    expect(after).toBeGreaterThanOrEqual(15 * MIN);
    expect(after).toBeLessThanOrEqual(16 * MIN);
    expect(again()[0].text).toContain(
      (p.first.text ?? "-").replace(/^Den: /, ""),
    );
    await minutes(p, 20);
    expect(again()).toHaveLength(1);
  });

  it("stays quiet when a new push replaced the head", async () => {
    const p = await finishedWatch();
    gh.pr(A, 1, SHA2);
    await minutes(p, 20);
    expect(again()).toHaveLength(0);
  });

  it("stays quiet when the pull request merged", async () => {
    const p = await finishedWatch();
    gh.pr(A, 1, SHA1, "merged");
    await minutes(p, 20);
    expect(again()).toHaveLength(0);
  });

  it("stays quiet when a person commented after the result", async () => {
    const p = await finishedWatch();
    await minutes(p, 3);
    gh.comment(A, 1, {
      login: "someone",
      created_at: new Date(t).toISOString(),
    });
    await minutes(p, 20);
    expect(again()).toHaveLength(0);
  });

  it("a bot's comment doesn't count: it still tells again", async () => {
    const p = await finishedWatch();
    await minutes(p, 3);
    const at = new Date(t).toISOString();
    gh.comment(A, 1, { login: "ci-helper", type: "Bot", created_at: at });
    gh.comment(A, 1, { login: "pr-text[bot]", created_at: at });
    await minutes(p, 20);
    expect(again()).toHaveLength(1);
  });

  it("an older comment, from before the result, doesn't count", async () => {
    gh.comment(A, 1, { login: "someone", created_at: "2030-01-01T11:00:00Z" });
    const p = await finishedWatch();
    await minutes(p, 20);
    expect(again()).toHaveLength(1);
  });

  it("stays quiet when the same agent watched the pull request again", async () => {
    const p = await finishedWatch();
    await minutes(p, 5);
    await p.w.create({
      agent: "den-lane-3",
      project: "north",
      repo: A,
      pr: 1,
      allowedRepos: [A],
    });
    await minutes(p, 20);
    expect(again().filter((d) => textOf(d).includes(`${p.id}-again`))).toEqual(
      [],
    );
    expect(p.id).toMatch(/^gw-/);
  });

  it("follows github.watch_retell_minutes", async () => {
    settings = { ...settings, retellMinutes: 30 };
    const p = await finishedWatch();
    await minutes(p, 20);
    expect(again()).toHaveLength(0);
    await minutes(p, 12);
    expect(again()).toHaveLength(1);
  });

  it("is a Setting: github.watch_retell_minutes, 15 by default, 5 to 45", () => {
    expect(githubWatchSettings({}).retellMinutes).toBe(15);
    const at = (v: unknown) =>
      githubWatchSettings({ github: { watch_retell_minutes: v } })
        .retellMinutes;
    expect(at(30)).toBe(30);
    expect(at(4)).toBe(15);
    expect(at(46)).toBe(15);
    expect(at("20")).toBe(15);
  });

  it("is a Setting: github.watch_retell_tries, 5 by default, 1 to 10", () => {
    expect(githubWatchSettings({}).retellTries).toBe(5);
    const at = (v: unknown) =>
      githubWatchSettings({ github: { watch_retell_tries: v } }).retellTries;
    expect(at(1)).toBe(1);
    expect(at(10)).toBe(10);
    expect(at(0)).toBe(5);
    expect(at(11)).toBe(5);
  });
});

describe("issue 2195: the re-tell spends the shared GitHub budget with the watcher's guards", () => {
  it("a pull request that's gone (404) counts as acted: one call, no re-tell", async () => {
    const p = await finishedWatch();
    stuck = (path) => (path.includes("/pulls/1") ? 404 : null);
    await minutes(p, 120);
    expect(again()).toHaveLength(0);
    expect(asked).toHaveLength(1);
  });

  it("an answer that never clears (502) backs off and gives up after github.watch_retell_tries", async () => {
    const p = await finishedWatch();
    stuck = (path) => (path.includes("/pulls/1") ? 502 : null);
    await minutes(p, 240);
    expect(again()).toHaveLength(0);
    expect(asked).toHaveLength(5);
  });

  it("tries again on the watcher's interval, doubling, up to github.watch_retell_tries", async () => {
    const p = await finishedWatch();
    settings = { ...settings, retellTries: 3, intervalSeconds: 120 };
    stuck = (path) => (path.includes("/pulls/1") ? 500 : null);
    const at: number[] = [];
    for (let i = 0; i < 60; i++) {
      const n = asked.length;
      await minutes(p, 1);
      if (asked.length > n) at.push(t);
    }
    expect(at).toHaveLength(3);
    expect([at[1] - at[0], at[2] - at[1]]).toEqual([2 * MIN, 4 * MIN]);
  });

  it("a 500 or 403 that brings the budget under github.api_budget_floor: no further call", async () => {
    for (const code of [500, 403]) {
      const p = await finishedWatch(`den-lane-${code}`);
      asked = [];
      stuck = (path) => {
        if (!path.includes("/pulls/1")) return null;
        gh.remaining = settings.budgetFloor - 1;
        return code;
      };
      await minutes(p, 30);
      expect(t).toBeLessThan(gh.reset * 1000);
      expect([code, asked.length]).toEqual([code, 1]);
      gh = new FakeGithub(now);
      gh.pr(A, 1, SHA1);
      sent = [];
    }
  });

  it("a stuck watch doesn't hold up another agent's due re-tell", async () => {
    gh.pr(A, 2, SHA1);
    const p = await finishedWatch();
    await p.w.create({
      agent: "den-lane-4",
      project: "north",
      repo: A,
      pr: 2,
      allowedRepos: [A],
    });
    stuck = (path) => (path.includes("/pulls/1") ? 502 : null);
    await minutes(p, 20);
    expect(again()).toHaveLength(1);
    expect(again()[0].agent).toBe("den-lane-4");
  });

  it("asks GitHub nothing while the budget is under github.api_budget_floor", async () => {
    const p = await finishedWatch();
    gh.remaining = settings.budgetFloor - 1;
    await p.w.create({
      agent: "den-lane-4",
      project: "north",
      repo: A,
      pr: 1,
      allowedRepos: [A],
    });
    asked = [];
    await minutes(p, 30);
    expect(asked).toHaveLength(0);
    expect(p.w.status().pausedUntil).not.toBeNull();
  });

  it("a rate-limit answer to its own call pauses the watcher, and it stops", async () => {
    const p = await finishedWatch();
    stuck = (path) => (path.includes("/pulls/1") ? 429 : null);
    await minutes(p, 30);
    expect(asked).toHaveLength(1);
    expect(p.w.status().pausedUntil).not.toBeNull();
  });
});

describe("issue 2195: a file watch tells its agent when the file is written", () => {
  const F = "/beds/auto/v1.2.3-dev.1/verdict.md";

  it("tells size and time once the file is written after the watch began, never the content", async () => {
    const p = pair();
    const r = p.f.watchFile({
      agent: "den-builder",
      project: "north",
      file: F,
    });
    expect(r.ok).toBe(true);
    await minutes(p, 3);
    expect(sent).toHaveLength(0);
    files.set(F, { mtimeMs: t + 1, size: 812 });
    await minutes(p, 1);
    expect(sent).toHaveLength(1);
    expect(textOf(sent[0])).toContain("den-builder");
    expect(textOf(sent[0])).toContain(F);
    const v = p.f.list("den-builder")[0];
    expect(sent[0].id).toMatch(new RegExp(`file-watch-${v.id}$`));
    expect(v).toMatchObject({
      state: "done",
      size: 812,
      writtenAt: new Date(t - MIN + 1).toISOString(),
      delivered: true,
      ended: false,
      retold: false,
    });
  });

  it("a file already there from before the watch isn't news", async () => {
    files.set(F, { mtimeMs: t - 10 * MIN, size: 5 });
    const p = pair();
    p.f.watchFile({ agent: "den-builder", project: "north", file: F });
    await minutes(p, 5);
    expect(sent).toHaveLength(0);
  });

  it("tells once more after github.watch_retell_minutes, unless the agent watched it again", async () => {
    const p = pair();
    p.f.watchFile({ agent: "den-builder", project: "north", file: F });
    files.set(F, { mtimeMs: t + 1, size: 9 });
    await minutes(p, 1);
    await minutes(p, 16);
    expect(again()).toHaveLength(1);
    expect(p.f.list("den-builder")[0].retold).toBe(true);
    await minutes(p, 20);
    expect(again()).toHaveLength(1);

    sent = [];
    const G = "/beds/auto/v1.2.3-dev.2/verdict.md";
    p.f.watchFile({ agent: "den-builder", project: "north", file: G });
    files.set(G, { mtimeMs: t + 1, size: 9 });
    await minutes(p, 2);
    p.f.watchFile({ agent: "den-builder", project: "north", file: G });
    await minutes(p, 20);
    expect(again()).toHaveLength(0);
  });

  it("ends after github.watch_max_open_hours and says so", async () => {
    const p = pair();
    p.f.watchFile({ agent: "den-builder", project: "north", file: F });
    t += settings.maxOpenHours * 3600_000;
    await minutes(p, 1);
    expect(sent).toHaveLength(1);
    const v = p.f.list("den-builder")[0];
    expect(sent[0].id).toMatch(new RegExp(`file-watch-${v.id}$`));
    expect(v).toMatchObject({ state: "done", ended: true, delivered: true });
    expect(v.size).toBeUndefined();
    await minutes(p, 30);
    expect(sent).toHaveLength(1);
  });

  it("a path the agent's sandbox can't read answers as a missing file: its size and time never appear", async () => {
    const p = pair();
    const H = "/den-state/web-sessions.json";
    const M = "/beds/auto/v9/verdict.md";
    const hidden = p.f.watchFile({
      agent: "den-builder",
      project: "north",
      file: H,
    });
    const missing = p.f.watchFile({
      agent: "den-builder",
      project: "north",
      file: M,
    });
    expect(hidden.ok && missing.ok).toBe(true);
    const shape = (r: typeof hidden) =>
      r.ok ? { ...r.watch, id: "", file: "" } : r;
    expect(shape(hidden)).toEqual(shape(missing));
    files.set(H, { mtimeMs: t + 1, size: 4242 });
    await minutes(p, 30);
    expect(sent).toHaveLength(0);
    const v = p.f.list("den-builder").find((x) => x.file === H)!;
    expect(v).toMatchObject({ state: "waiting", delivered: false });
    expect(v.size).toBeUndefined();
    expect(v.writtenAt).toBeUndefined();
    expect(JSON.stringify(p.f.list("den-builder"))).not.toContain("4242");
  });

  it("the rule is the watching agent's own: a path hidden from it is never told, even once written", async () => {
    const p = pair();
    const F2 = "/beds/other-of-den-builder/verdict.md";
    p.f.watchFile({ agent: "den-builder", project: "north", file: F2 });
    files.set(F2, { mtimeMs: t + 1, size: 7 });
    await minutes(p, 5);
    expect(sent).toHaveLength(0);
    expect(p.f.list("den-builder")[0].size).toBeUndefined();
  });

  it("looks at the resolved path it checked, never the name again: a link swapped later can't point elsewhere", async () => {
    const p = pair();
    p.f.watchFile({
      agent: "den-builder",
      project: "north",
      file: "/beds/link.md",
    });
    files.set("/beds/link.md", { mtimeMs: t + 1, size: 1 });
    await minutes(p, 3);
    expect(sent).toHaveLength(0);
    files.set("/beds/real.md", { mtimeMs: t + 1, size: 2 });
    await minutes(p, 1);
    expect(sent).toHaveLength(1);
    expect(p.f.list("den-builder")[0].size).toBe(2);
  });

  it("refuses a path that isn't absolute or has .. in it", () => {
    const { f } = pair();
    for (const file of ["verdict.md", "/a/../etc/passwd", "/a/./b", ""])
      expect(f.watchFile({ agent: "x", project: "north", file }).ok).toBe(
        false,
      );
  });

  it("cancel stops only the agent's own file watch", () => {
    const { f } = pair();
    const r = f.watchFile({ agent: "a", project: "north", file: F });
    if (!r.ok) throw new Error("not made");
    expect(f.cancel("b", r.watch.id)).toBe(false);
    expect(f.cancel("a", r.watch.id)).toBe(true);
    expect(f.list("a")).toHaveLength(0);
  });

  it("keeps file watches and re-tells across a restart (its own state file)", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fw-"));
    const file = path.join(dir, "follow-ups.json");
    const mk = () =>
      new WatchFollowUps({
        get: (p) => gh.get(p),
        relay: async (dv) => {
          sent.push(dv);
          return true;
        },
        watches: () => [],
        retellMinutes: () => 15,
        maxOpenHours: () => 24,
        now,
        stat: (p) => files.get(p) ?? null,
        file,
      });
    mk().watchFile({ agent: "a", project: "north", file: F });
    expect(mk().list("a")).toHaveLength(1);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
