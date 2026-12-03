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
  const f = new WatchFollowUps({
    get: (p) => gh.get(p),
    relay: async (dv) => {
      sent.push(dv);
      return true;
    },
    watches: () => w.watches,
    retellMinutes: () => settings.retellMinutes,
    maxOpenHours: () => settings.maxOpenHours,
    now,
    stat: (p) => files.get(p) ?? null,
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
  expect(sent.map(textOf).join(" ")).toContain("finished");
  sent = [];
  return { ...p, id: r.ok ? r.watch.id : "" };
}

const again = () => sent.filter((d) => textOf(d).includes("still waiting"));

beforeEach(() => {
  t = Date.parse("2030-01-01T12:00:00Z");
  gh = new FakeGithub(now);
  sent = [];
  files = new Map();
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
    expect(textOf(again()[0])).toContain("den-lane-3");
    expect(textOf(again()[0])).toMatch(/still waiting after 1[56] minutes/);
    expect(textOf(again()[0])).toContain("1 passed");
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
    expect(textOf(sent[0])).toContain("812 bytes");
    expect(p.f.list("den-builder")[0].state).toBe("done");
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
    expect(textOf(sent[0])).toContain("ended");
    await minutes(p, 30);
    expect(sent).toHaveLength(1);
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
