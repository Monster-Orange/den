import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { describe, expect, it } from "@jest/globals";
import { COACH_DEFAULTS } from "../../../src/coach/settings.js";
import { stuckTick } from "../../../src/coach/stuck-watch.js";
import type { GhGraphql } from "../../../src/github/watch/gh-http.js";

const MIN = 60_000;
const NOW = Date.parse("2026-12-10T20:00:00Z");
const ago = (m: number) => new Date(NOW - m * MIN).toISOString();

const ctx = (context: string, state: string, minutes: number, extra = {}) => ({
  context,
  state,
  createdAt: ago(minutes),
  ...extra,
});

function setup(
  contexts: unknown[],
  o: { suites?: unknown[]; told?: boolean[] } = {},
) {
  const queries: string[] = [];
  const query: GhGraphql = async (q) => {
    queries.push(q);
    return {
      status: 200,
      headers: {},
      body: {
        data: {
          repository: {
            pullRequests: { nodes: [] },
            object: { text: JSON.stringify({ name: "@o/p" }) },
            refs: {
              nodes: [
                {
                  name: "v0.4.106-dev.1",
                  target: {
                    oid: "b".repeat(40),
                    committedDate: ago(120),
                    status: { contexts },
                  },
                },
              ],
            },
            defaultBranchRef: {
              target: { checkSuites: { nodes: o.suites ?? [] } },
            },
          },
        },
      },
    };
  };
  const items: {
    subject: string;
    msg?: { key: string; vars: Record<string, string | number> };
  }[] = [];
  const told: { repo: string; text: string }[] = [];
  const answers = [...(o.told ?? [])];
  const d = {
    stateDir: fs.mkdtempSync(path.join(os.tmpdir(), "ping-2477-")),
    settings: () => ({ ...COACH_DEFAULTS }),
    repos: () => ["o/p"],
    query,
    mayCall: () => true,
    bell: () => ({
      add: (n: (typeof items)[number]) => {
        items.push(n);
        return null;
      },
    }),
    tell: async (repo: string, text: string) => {
      told.push({ repo, text });
      return answers.shift() ?? true;
    },
    now: () => NOW,
    npm: async () => ({
      status: 200,
      etag: null,
      body: { "dist-tags": { latest: "0.4.105" }, time: {} },
    }),
  };
  const keys = () => items.map((i) => i.msg?.key);
  return { d, items, told, queries, keys };
}

const bed = (m: number) => ctx("release/bed", "SUCCESS", m);
const run = (minutes: number, status: string, conclusion: string | null) => ({
  createdAt: ago(minutes),
  updatedAt: ago(minutes),
  status,
  conclusion,
  workflowRun: { file: { path: ".github/workflows/release.yml" } },
});

describe("issue 2477 criterion 3: a refused step pings", () => {
  it("rings the bell and tells the coordinating session, with step, code and link", async () => {
    const w = setup([
      bed(10),
      ctx("release/promote", "FAILURE", 1, {
        description: "step=rel-branch code=rel-branch-differs",
        targetUrl: "https://example.test/run/7",
      }),
    ]);
    await stuckTick(w.d);
    expect(w.keys()).toEqual(["bell.m.stuckRefused"]);
    expect(w.items[0].msg?.vars).toMatchObject({
      id: "v0.4.106-dev.1",
      step: "rel-branch",
      code: "rel-branch-differs",
      line: "https://example.test/run/7",
    });
    expect(w.told).toHaveLength(1);
    expect(w.told[0].repo).toBe("o/p");
    for (const part of [
      "rel-branch-differs",
      "v0.4.106-dev.1",
      "https://example.test/run/7",
    ])
      expect(w.told[0].text).toContain(part);
    await stuckTick(w.d);
    expect(w.items).toHaveLength(1);
    expect(w.told).toHaveLength(1);
  });

  it("tells the session again until it takes the message", async () => {
    const w = setup([bed(20)], { told: [false, true] });
    for (let i = 0; i < 3; i++) await stuckTick(w.d);
    expect(w.told).toHaveLength(2);
    expect(w.items).toHaveLength(1);
  });

  it("reads the status description and link", async () => {
    const w = setup([]);
    await stuckTick(w.d);
    expect(w.queries[0]).toMatch(/contexts\{[^}]*description[^}]*targetUrl/);
    expect(w.queries[0]).toContain("checkSuites(last:");
  });
});

describe("issue 2477 criterion 4: no promote 15 minutes after a pass", () => {
  it("pings at 15 minutes and not before", async () => {
    const early = setup([bed(14)]);
    await stuckTick(early.d);
    expect(early.keys()).toEqual([]);
    const late = setup([bed(15)]);
    await stuckTick(late.d);
    expect(late.keys()).toEqual(["bell.m.stuckBed"]);
    expect(late.told).toHaveLength(1);
  });

  it.each([
    ["a run in progress", [], [run(5, "IN_PROGRESS", null)]],
    ["a fresh dispatch", [ctx("release/promote", "PENDING", 5)], []],
    ["a finished promote", [ctx("release/promote", "SUCCESS", 30)], []],
  ])("%s is a started promote", async (_n, extra, suites) => {
    const w = setup([bed(40), ...extra], { suites });
    await stuckTick(w.d);
    expect(w.keys()).toEqual([]);
  });

  it.each([
    [
      "a dispatch that went nowhere",
      [ctx("release/promote", "PENDING", 30)],
      [],
    ],
    ["a failed run", [], [run(5, "COMPLETED", "FAILURE")]],
  ])("%s still pings", async (_n, extra, suites) => {
    const w = setup([bed(40), ...extra], { suites });
    await stuckTick(w.d);
    expect(w.keys()).toEqual(["bell.m.stuckBed"]);
  });
});
