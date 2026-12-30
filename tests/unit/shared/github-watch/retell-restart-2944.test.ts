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
const MIN = 60_000;

let t = Date.parse("2030-01-01T12:00:00Z");
const now = () => t;
let gh: FakeGithub;
let sent: Delivery[];
let settings: GithubWatchSettings;

beforeEach(() => {
  t = Date.parse("2030-01-01T12:00:00Z");
  gh = new FakeGithub(now);
  sent = [];
  settings = { ...githubWatchSettings({}), intervalSeconds: 60 };
  gh.pr(A, 1, SHA1);
  gh.check(A, SHA1, {
    id: 11,
    name: "lint",
    status: "completed",
    conclusion: "success",
    suite: 5,
  });
});

describe("issue 2944: a re-tell is sent once, across a restart", () => {
  it("sends the still-waiting line once, though the follow-ups restart every few minutes", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rt-"));
    const file = path.join(dir, "follow-ups.json");
    const relay = async (dv: Delivery) => {
      sent.push(dv);
      return true;
    };
    const w = new GithubWatcher({
      get: (p) => gh.get(p),
      settings: () => settings,
      relay,
      now,
    });
    const mk = () =>
      new WatchFollowUps({
        get: (p) => gh.get(p),
        mayCall: () => !w.paused(),
        noteAnswer: (r) => w.noteRate(r),
        relay,
        watches: () => w.watches,
        retellMinutes: () => settings.retellMinutes,
        retellTries: () => settings.retellTries,
        intervalSeconds: () => settings.intervalSeconds,
        maxOpenHours: () => settings.maxOpenHours,
        now,
        file,
      });
    await w.create({
      agent: "planner",
      project: "north",
      repo: A,
      pr: 1,
      allowedRepos: [A],
    });
    let f = mk();
    for (let i = 0; i < 90; i++) {
      t += MIN;
      await w.tick();
      await w.deliver();
      if (i % 3 === 0) f = mk();
      await f.tick();
    }
    const again = sent.filter((d) => d.id.endsWith("-again"));
    expect(again).toHaveLength(1);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
