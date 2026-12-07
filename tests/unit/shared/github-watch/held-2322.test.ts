import { beforeEach, describe, expect, it } from "@jest/globals";
import { GithubWatcher } from "../../../../src/github/watch/watcher.js";
import { type GithubWatchSettings } from "../../../../src/github/watch/settings.js";
import type { Delivery } from "../../../../src/hub-link/hub-delivery.js";
import { FakeGithub } from "./fake-github.js";

const A = "acme/north";
const SHA1 = "a1".repeat(20);
const SHA2 = "b2".repeat(20);
const SHA3 = "c3".repeat(20);
const MIN = 60_000;

let t = Date.parse("2030-01-01T12:00:00Z");
const now = () => t;
let gh: FakeGithub;
let sent: Delivery[];
let landed: Set<string>;
let settings: GithubWatchSettings;

const watcher = () =>
  new GithubWatcher({
    get: (p) => gh.get(p),
    settings: () => settings,
    relay: async (dv) => {
      sent.push(dv);
      return true;
    },
    landed: (id) => landed.has(id),
    now,
  });
const ask = (pr: number, agent = "planner") => ({
  agent,
  project: "north",
  repo: A,
  pr,
  allowedRepos: [A],
});
const running = (sha: string, id = 11) =>
  gh.check(A, sha, {
    id,
    name: "lint",
    status: "in_progress",
    conclusion: null,
    suite: 5,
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
  landed = new Set();
  settings = {
    intervalSeconds: 60,
    maxIntervalSeconds: 60,
    budgetFloor: 500,
    watchesMax: 50,
    staleMinutes: 60,
    maxOpenHours: 24,
    rerunLookMinutes: 5,
    retellMinutes: 15,
    retellTries: 5,
  };
  gh.pr(A, 1, SHA1);
  gh.pr(A, 2, SHA2);
  gh.pr(A, 3, SHA3);
});

describe("delivered means it reached the agent (2322)", () => {
  it("held by the session: not delivered; delivered once it lands", async () => {
    const w = watcher();
    running(SHA1);
    await w.create(ask(1));
    gh.pr(A, 1, SHA1, "merged");
    await minutes(w, 15);
    expect(sent).toHaveLength(1);
    expect(w.list("planner")[0].delivered).toBe(false);
    await minutes(w, 3);
    expect(sent).toHaveLength(1);
    expect(w.list("planner")[0].delivered).toBe(false);
    landed.add(sent[0].id);
    await minutes(w, 1);
    expect(w.list("planner")[0].delivered).toBe(true);
    expect(sent).toHaveLength(1);
  });

  it("landed at once (idle agent): delivered on the same tick", async () => {
    const w = watcher();
    running(SHA1);
    await w.create(ask(1));
    gh.pr(A, 1, SHA1, "merged");
    const orig = sent.push.bind(sent);
    sent.push = (dv) => (landed.add(dv.id), orig(dv));
    await minutes(w, 15);
    expect(w.list("planner")[0].delivered).toBe(true);
  });
});
