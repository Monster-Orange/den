import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { describe, expect, it } from "@jest/globals";
import { COACH_DEFAULTS } from "../../../src/coach/settings.js";
import { stuckTick } from "../../../src/coach/stuck-watch.js";
import {
  makeNpmReader,
  type NpmFetch,
} from "../../../src/coach/release-steps.js";
import type { GhGraphql } from "../../../src/github/watch/gh-http.js";

const MIN = 60_000;
const NOW = Date.parse("2026-12-04T12:00:00Z");
const ago = (m: number) => new Date(NOW - m * MIN).toISOString();
const REPO = "Monster-Orange/den";
const SHA = "b".repeat(40);

const tagNode = (
  over: Record<string, unknown> = {},
  contexts: unknown[] = [],
) => ({
  name: "v0.4.100-dev.2",
  target: {
    __typename: "Commit",
    oid: SHA,
    committedDate: ago(40),
    status: { contexts },
  },
  ...over,
});
const bed = (state: string, minutes: number) => ({
  context: "release/bed",
  state,
  createdAt: ago(minutes),
});
const suite = (
  minutes: number,
  conclusion: string | null,
  path = ".github/workflows/release.yml",
) => ({
  createdAt: ago(minutes),
  updatedAt: ago(minutes),
  status: conclusion ? "COMPLETED" : "IN_PROGRESS",
  conclusion,
  workflowRun: { event: "WORKFLOW_DISPATCH", file: { path } },
});

function world(
  o: { tags?: unknown[]; suites?: unknown[]; repo?: unknown } = {},
) {
  const calls: string[] = [];
  const query: GhGraphql = async (q) => {
    calls.push(q);
    return {
      status: 200,
      headers: {},
      body: {
        data: {
          repository: o.repo ?? {
            pullRequests: { nodes: [] },
            object: { text: JSON.stringify({ name: "@o/p" }) },
            refs: { nodes: o.tags ?? [] },
            defaultBranchRef: {
              target: { checkSuites: { nodes: o.suites ?? [] } },
            },
          },
        },
      },
    };
  };
  return { calls, query };
}

function npmWith(published: string[], latest = "0.4.99") {
  const gets: (string | undefined)[] = [];
  const fetchNpm: NpmFetch = async (_url, etag) => {
    gets.push(etag);
    return {
      status: 200,
      etag: '"e1"',
      body: {
        "dist-tags": { latest },
        time: Object.fromEntries(published.map((v) => [v, ago(5)])),
      },
    };
  };
  return { gets, fetchNpm };
}

const bell = () => {
  const items: { subject: string; msg?: { key: string } }[] = [];
  return {
    items,
    add: (n: (typeof items)[number]) => {
      items.push(n);
      return null;
    },
  };
};

function deps(
  g: ReturnType<typeof world>,
  n: ReturnType<typeof npmWith>,
  b = bell(),
) {
  return {
    b,
    d: {
      stateDir: fs.mkdtempSync(path.join(os.tmpdir(), "steps-2280-")),
      settings: () => ({
        ...COACH_DEFAULTS,
        findings: { ...COACH_DEFAULTS.findings },
        judge: { ...COACH_DEFAULTS.judge },
      }),
      repos: () => [REPO],
      query: g.query,
      mayCall: () => true,
      bell: () => b,
      now: () => NOW,
      npm: n.fetchNpm,
    },
  };
}

const codes = (b: ReturnType<typeof bell>) =>
  b.items.map((i) => i.msg?.key).sort();

describe("issue 2280: the dev tag and bed verdict", () => {
  it("a dev tag with no release/bed status for 30 minutes alerts once", async () => {
    const g = world({ tags: [tagNode()] });
    const { d, b } = deps(g, npmWith([]));
    expect((await stuckTick(d)).sent).toBe(1);
    expect((await stuckTick(d)).sent).toBe(0);
    expect(codes(b)).toEqual(["bell.m.stuckTag"]);
    expect(b.items[0].subject).toBe(
      "record:stuck:dev_tag_no_verdict:v0.4.100-dev.2",
    );
  });
  it("a pending bed verdict is the same stall; a fresh tag is not stuck yet", async () => {
    const pending = deps(
      world({ tags: [tagNode({}, [bed("PENDING", 35)])] }),
      npmWith([]),
    );
    expect((await stuckTick(pending.d)).sent).toBe(1);
    const fresh = deps(
      world({
        tags: [
          tagNode({
            target: {
              oid: SHA,
              committedDate: ago(5),
              status: { contexts: [] },
            },
          }),
        ],
      }),
      npmWith([]),
    );
    expect((await stuckTick(fresh.d)).sent).toBe(0);
  });
  it("a failed verdict is a verdict: no alert; an annotated tag reads its own date", async () => {
    const failed = deps(
      world({ tags: [tagNode({}, [bed("FAILURE", 35)])] }),
      npmWith([]),
    );
    expect((await stuckTick(failed.d)).sent).toBe(0);
    const annotated = deps(
      world({
        tags: [
          {
            name: "v0.4.100-dev.3",
            target: {
              __typename: "Tag",
              tagger: { date: ago(50) },
              target: {
                oid: SHA,
                committedDate: ago(1),
                status: { contexts: [] },
              },
            },
          },
        ],
      }),
      npmWith([]),
    );
    expect((await stuckTick(annotated.d)).sent).toBe(1);
  });
});

describe("issue 2280: the promote step", () => {
  it("a release/bed success with no release run alerts once", async () => {
    const g = world({ tags: [tagNode({}, [bed("SUCCESS", 40)])] });
    const { d, b } = deps(g, npmWith([]));
    expect((await stuckTick(d)).sent).toBe(1);
    expect((await stuckTick(d)).sent).toBe(0);
    expect(codes(b)).toEqual(["bell.m.stuckBed"]);
  });
  it("a release run after the pass, or one for another workflow, is read right", async () => {
    const promoted = deps(
      world({
        tags: [tagNode({}, [bed("SUCCESS", 40)])],
        suites: [suite(10, "SUCCESS")],
      }),
      npmWith([]),
    );
    expect((await stuckTick(promoted.d)).sent).toBe(0);
    const other = deps(
      world({
        tags: [tagNode({}, [bed("SUCCESS", 40)])],
        suites: [suite(10, "SUCCESS", ".github/workflows/ci.yml")],
      }),
      npmWith([]),
    );
    expect((await stuckTick(other.d)).sent).toBe(1);
  });
});

describe("issue 2280: the npm step", () => {
  const green = () =>
    world({
      tags: [tagNode({}, [bed("SUCCESS", 120)])],
      suites: [suite(60, "SUCCESS")],
    });
  it("a green release run with npm still on the old version alerts once", async () => {
    const { d, b } = deps(green(), npmWith(["0.4.99"], "0.4.99"));
    expect((await stuckTick(d)).sent).toBe(1);
    expect((await stuckTick(d)).sent).toBe(0);
    expect(codes(b)).toEqual(["bell.m.stuckPromote"]);
  });
  it("npm with the version published alerts nothing", async () => {
    const { d } = deps(green(), npmWith(["0.4.99", "0.4.100"], "0.4.100"));
    expect((await stuckTick(d)).sent).toBe(0);
  });
  it("an unreachable npm is unknown and alerts nothing", async () => {
    const down = deps(green(), {
      gets: [],
      fetchNpm: async () => {
        throw new Error("offline");
      },
    });
    expect((await stuckTick(down.d)).sent).toBe(0);
    const bad = deps(green(), {
      gets: [],
      fetchNpm: async () => ({ status: 503, etag: null, body: null }),
    });
    expect((await stuckTick(bad.d)).sent).toBe(0);
  });
});

describe("issue 2280: a tag is done once npm has its version", () => {
  const bedPass = () => tagNode({}, [bed("SUCCESS", 120)]);
  it("the 0.4.99 shape: bed success, npm has the version, the release run is on main: no alert", async () => {
    const g = world({ tags: [bedPass()], suites: [] });
    const { d, b } = deps(g, npmWith(["0.4.99", "0.4.100"], "0.4.100"));
    expect((await stuckTick(d)).sent).toBe(0);
    expect(b.items).toHaveLength(0);
  });
  it("any later version on npm also finishes the tag; an older one does not", async () => {
    const later = deps(
      world({ tags: [bedPass()] }),
      npmWith(["0.4.101"], "0.4.101"),
    );
    expect((await stuckTick(later.d)).sent).toBe(0);
    const older = deps(
      world({ tags: [bedPass()] }),
      npmWith(["0.4.99"], "0.4.99"),
    );
    expect((await stuckTick(older.d)).sent).toBe(1);
  });
  it("a repo whose package.json can't be read is unknown for the npm-judged steps", async () => {
    const g = world({
      repo: {
        pullRequests: { nodes: [] },
        object: null,
        refs: { nodes: [bedPass()] },
        defaultBranchRef: { target: { checkSuites: { nodes: [] } } },
      },
    });
    expect((await stuckTick(deps(g, npmWith([])).d)).sent).toBe(0);
  });
});

describe("issue 2280: sources, calls and the cache", () => {
  it("an unreachable GitHub or a query without the release fields is unknown", async () => {
    const noFields = deps(
      world({ repo: { pullRequests: { nodes: [] } } }),
      npmWith([]),
    );
    expect((await stuckTick(noFields.d)).sent).toBe(0);
    const paused = deps(world({ tags: [tagNode()] }), npmWith([]));
    expect((await stuckTick({ ...paused.d, mayCall: () => false })).sent).toBe(
      0,
    );
  });
  it("a tick is one GitHub call and one npm GET, however many steps read", async () => {
    const g = world({
      tags: [tagNode({}, [bed("SUCCESS", 120)])],
      suites: [suite(60, "SUCCESS")],
    });
    const n = npmWith([]);
    const { d } = deps(g, n);
    await stuckTick(d);
    expect(g.calls).toHaveLength(1);
    expect(n.gets).toHaveLength(1);
    await stuckTick({
      ...d,
      stateDir: fs.mkdtempSync(path.join(os.tmpdir(), "steps-2280-")),
    });
    expect(g.calls).toHaveLength(2);
    expect(n.gets).toHaveLength(2);
  });
  it("npm is cached by its ETag: the next GET sends it, a 304 reuses the body", async () => {
    const sent: (string | undefined)[] = [];
    const reader = makeNpmReader(async (_url, etag) => {
      sent.push(etag);
      return etag
        ? { status: 304, etag, body: null }
        : {
            status: 200,
            etag: '"e9"',
            body: {
              "dist-tags": { latest: "1.0.0" },
              time: { "1.0.0": ago(1) },
            },
          };
    });
    const a = await reader("@o/p");
    const b = await reader("@o/p");
    expect(sent).toEqual([undefined, '"e9"']);
    expect(b).toEqual(a);
    expect(a?.latest).toBe("1.0.0");
  });
});
