import { beforeEach, describe, expect, it } from "@jest/globals";
import { GithubWatcher } from "../../../../src/github/watch/watcher.js";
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

const watcher = (landed: (id: string) => boolean) =>
  new GithubWatcher({
    get: (p) => gh.get(p),
    settings: () => settings,
    relay: async (dv) => {
      sent.push(dv);
      return true;
    },
    landed,
    now,
  });

async function minutes(w: GithubWatcher, mins: number) {
  for (let i = 0; i < mins; i++) {
    t += MIN;
    await w.tick();
    await w.deliver();
  }
}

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

describe("issue 2944: a finished watch is told once", () => {
  it("is sent once over 40 rounds while Den does not yet see it typed", async () => {
    const w = watcher(() => false);
    await w.create({
      agent: "planner",
      project: "north",
      repo: A,
      pr: 1,
      allowedRepos: [A],
    });
    await minutes(w, 40);
    expect(sent).toHaveLength(1);
  });

  it("is marked delivered once Den sees it typed, and is not sent again", async () => {
    let typed = false;
    const w = watcher(() => typed);
    await w.create({
      agent: "planner",
      project: "north",
      repo: A,
      pr: 1,
      allowedRepos: [A],
    });
    await minutes(w, 5);
    expect(w.list("planner")[0].delivered).toBe(false);
    typed = true;
    await minutes(w, 5);
    expect(w.list("planner")[0].delivered).toBe(true);
    await minutes(w, 30);
    expect(sent).toHaveLength(1);
  });
});
