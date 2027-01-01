import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import { readReleases } from "../../../src/coach/measures/releases.js";
import {
  collectMeasures,
  readMeasures,
} from "../../../src/coach/measures/rollup.js";
import { summarize } from "../../../src/coach/measures/sum.js";
import {
  checkCoachConfig,
  patchCoachIdleMinutes,
  userCoach,
} from "../../../src/coach/settings.js";
import type { GhResponse } from "../../../src/github/watch/gh-http.js";
import type { AgentRecord } from "../../../src/shared/agents/records.js";

const at = (day: number, h = 12) => new Date(2026, 11, day, h).getTime();
const iso = (ms: number) => new Date(ms).toISOString();
const HOUR = 3_600_000;
const NOW = at(30);
const THIS_WEEK = "2026-12-27";
const LAST_WEEK = "2026-12-20";

let dir = "";
beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-797r-")));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

function clone(commits: { at: number; tag?: string }[]): string {
  const repo = path.join(dir, "clone");
  fs.mkdirSync(repo);
  const git = (args: string[], env: Record<string, string> = {}) =>
    execFileSync("git", args, {
      cwd: repo,
      env: { ...process.env, ...env },
      stdio: "ignore",
      timeout: 30_000,
    });
  git(["init", "-q"]);
  for (const c of commits) {
    git(
      [
        ...["-c", "user.name=x", "-c", "user.email=x@example.invalid"],
        ...["-c", "commit.gpgsign=false", "commit", "-q", "--allow-empty"],
        ...["-m", "x", "--date", iso(c.at)],
      ],
      { GIT_COMMITTER_DATE: iso(c.at) },
    );
    if (c.tag) git(["tag", c.tag]);
  }
  return repo;
}

const node = (tagName: string, ms: number, more = {}) => ({
  tagName,
  publishedAt: iso(ms),
  createdAt: iso(ms),
  isDraft: false,
  isPrerelease: false,
  ...more,
});

const page = (nodes: unknown[], next: string | null = null): GhResponse => ({
  status: 200,
  headers: {},
  body: {
    data: {
      repository: {
        releases: {
          nodes,
          pageInfo: { hasNextPage: !!next, endCursor: next },
        },
      },
    },
  },
});

const read = (
  answers: GhResponse[],
  more: { clone?: string; mayCall?: () => boolean; asked?: string[] } = {},
) =>
  readReleases({
    repos: [{ repo: "acme/shop", projects: ["north"], clone: more.clone }],
    since: at(13, 0),
    mayCall: more.mayCall ?? (() => true),
    query: async (q) => {
      more.asked?.push(q);
      return answers.shift()!;
    },
  }).then((r) => r["acme/shop"]!);

describe("issue 797: releases published on GitHub", () => {
  it("counts published releases only, with the time from first commit", async () => {
    const repo = clone([
      { at: at(20, 1), tag: "v1" },
      { at: at(21, 8) },
      { at: at(21, 9), tag: "v2" },
    ]);
    const got = await read(
      [
        page([
          node("v3", at(24), { isDraft: true }),
          node("v2-dev.1", at(23), { isPrerelease: true }),
          node("v2", at(22, 8)),
          node("v1", at(10)),
        ]),
      ],
      { clone: repo },
    );
    expect(got).toEqual({
      projects: ["north"],
      releases: [{ at: at(22, 8), lead: 24 * HOUR }, { at: at(10) }],
    });
  });

  it("a tag the local clone doesn't have gives no lead time", async () => {
    const repo = clone([{ at: at(20, 1), tag: "v1" }]);
    const got = await read([page([node("v2", at(22)), node("v1", at(21))])], {
      clone: repo,
    });
    expect(got.releases).toEqual([{ at: at(22) }, { at: at(21) }]);
  });

  it("reads further pages until it is older than the weeks it counts", async () => {
    const asked: string[] = [];
    const got = await read(
      [page([node("v3", at(22))], "c1"), page([node("v2", at(1))], "c2")],
      { asked },
    );
    expect(asked).toHaveLength(2);
    expect(asked[1]).toContain('after:"c1"');
    expect(got.releases).toHaveLength(2);
  });

  const failure = (status: number, error = "", body: unknown = null) => ({
    status,
    headers: {},
    body,
    error,
  });

  it.each([
    ["signin", failure(401)],
    ["signin", failure(0, "To get started, run: gh auth login")],
    ["access", failure(403)],
    ["access", failure(200, "", { errors: [{ type: "NOT_FOUND" }] })],
    ["offline", failure(0, "error connecting to api.github.com")],
    ["unknown", failure(502)],
  ])("says why it couldn't read: %s", async (why, answer) => {
    expect(await read([answer])).toEqual({ projects: ["north"], failed: why });
  });

  it("asks nothing when GitHub's budget is low", async () => {
    const asked: string[] = [];
    const got = await read([], { asked, mayCall: () => false });
    expect([got.failed, asked.length]).toEqual(["budget", 0]);
  });
});

describe("issue 797: releases in a week's measures", () => {
  const collect = (releases: unknown, now = NOW) =>
    collectMeasures({
      stateDir: dir,
      gateDir: dir,
      now,
      records: [] as AgentRecord[],
      releases: async () => releases as never,
    });
  const good = {
    "acme/shop": {
      projects: ["north", "south"],
      releases: [
        { at: at(22), lead: 2 * HOUR },
        { at: at(23), lead: 6 * HOUR },
      ],
    },
    "acme/depot": {
      projects: ["south"],
      releases: [{ at: at(24), lead: 4 * HOUR }],
    },
  };

  it("counts each repo once, and takes the middle lead time", async () => {
    const { weeks } = await collect(good);
    expect(summarize(weeks, LAST_WEEK, {}).releases).toEqual({
      count: 3,
      lead: 4 * HOUR,
    });
    expect(summarize(weeks, LAST_WEEK, { project: "north" }).releases).toEqual({
      count: 2,
      lead: 4 * HOUR,
    });
    expect(summarize(weeks, THIS_WEEK, {}).releases).toEqual({ count: 0 });
  });

  it("releases are per project: none for one agent", async () => {
    const { weeks } = await collect(good);
    expect(
      summarize(weeks, LAST_WEEK, { agent: "worker" }).releases,
    ).toBeUndefined();
  });

  it("a failed read is no data with its reason, never 0", async () => {
    const { weeks } = await collect({
      ...good,
      "acme/depot": { projects: ["south"], failed: "access" },
    });
    const all = summarize(weeks, LAST_WEEK, {});
    expect([all.releases, all.releasesFailed]).toEqual([undefined, "access"]);
    expect(
      summarize(weeks, LAST_WEEK, { project: "north" }).releases?.count,
    ).toBe(2);
  });

  it("keeps what it read when a later read fails", async () => {
    await collect(good);
    await collect(
      { "acme/shop": { projects: ["north"], failed: "offline" } },
      NOW + HOUR,
    );
    const { weeks } = readMeasures(dir)!;
    expect(
      summarize(weeks, LAST_WEEK, { project: "north" }).releases?.count,
    ).toBe(2);
  });
});

describe("issue 797: the idle-time setting", () => {
  it("is optional, a whole number of minutes from 1 to 240", () => {
    expect(checkCoachConfig({}).idle_minutes).toBeUndefined();
    expect(checkCoachConfig({ idle_minutes: 15 }).idle_minutes).toBe(15);
    for (const bad of [0, 241, 1.5, "15"])
      expect(() => checkCoachConfig({ idle_minutes: bad })).toThrow(
        "agents.coach.idle_minutes",
      );
    expect(userCoach(undefined, { idle_minutes: 5 }, false).idle_minutes).toBe(
      5,
    );
  });

  it("saves to the person's settings, and clears", () => {
    const user: Record<string, unknown> = {};
    expect(patchCoachIdleMinutes(user, 20)).toEqual({ ok: true });
    expect(user).toEqual({ agents: { coach: { idle_minutes: 20 } } });
    expect(patchCoachIdleMinutes(user, 0).ok).toBe(false);
    patchCoachIdleMinutes(user, null);
    expect(user).toEqual({});
  });

  it("a week already counted keeps the number it was counted with", async () => {
    const collect = (idleMinutes: number) =>
      collectMeasures({
        stateDir: dir,
        gateDir: dir,
        now: NOW,
        idleMinutes,
        records: [
          { id: "worker", workspace: "north", runtime: "den-claude" },
        ] as unknown as AgentRecord[],
        files: () => [],
      });
    await collect(10);
    const { weeks } = await collect(30);
    expect(weeks[THIS_WEEK].idleMinutes).toBe(10);
  });
});
