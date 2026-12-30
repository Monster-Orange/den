import { describe, expect, it } from "@jest/globals";
import {
  duration,
  firstWeek,
  summarize,
  stepWeek,
  tokenCount,
} from "../../../src/coach/measures/sum.js";

const MIN = 60_000;
const t = (input: number, cacheRead: number) => ({
  input,
  output: 1,
  cacheRead,
  cacheWrite: 0,
  calls: 1,
});
const week = (agents: Record<string, unknown>) => ({
  at: "",
  idleMinutes: 10,
  agents,
});
const weeks = {
  "2026-12-20": week({
    a: {
      project: "north",
      tokens: t(10, 90),
      idle: 5 * MIN,
      person: { p1: 10 * MIN, p2: 20 * MIN },
      queue: { q1: MIN },
    },
    b: { project: "south", tokens: t(30, 70), idle: 0, person: {} },
    c: { project: "south" },
  }),
} as never;

describe("issue 797: what the Measures view adds up", () => {
  it("the cache hit rate counts cache writes as input not read", () => {
    const one = {
      "2026-12-20": week({
        a: { project: "north", tokens: { ...t(10, 80), cacheWrite: 10 } },
      }),
    };
    expect(summarize(one as never, "2026-12-20", {}).hit).toBeCloseTo(0.8);
  });

  it("all agents: sums, and one cache hit rate over all of them", () => {
    const s = summarize(weeks, "2026-12-20", {});
    expect(s.tokens?.input).toBe(40);
    expect(s.hit).toBeCloseTo(160 / 200);
    expect(s.person).toEqual({ ms: 30 * MIN, count: 2 });
    expect(s.queue).toEqual({ ms: MIN, count: 1 });
    expect(s.idle).toBe(5 * MIN);
    expect(s.rows.map((r) => r.agent)).toEqual(["a", "b", "c"]);
  });

  it("a project or an agent changes every number", () => {
    const south = summarize(weeks, "2026-12-20", { project: "south" });
    expect([south.tokens?.input, south.person?.ms]).toEqual([30, 0]);
    const a = summarize(weeks, "2026-12-20", { agent: "a" });
    expect(a.tokens?.input).toBe(10);
  });

  it("what wasn't recorded is absent, never 0", () => {
    const c = summarize(weeks, "2026-12-20", { agent: "c" });
    expect([c.tokens, c.hit, c.person, c.queue, c.idle]).toEqual(
      Array(5).fill(undefined),
    );
    expect(summarize(weeks, "2026-12-20", { agent: "b" }).queue).toBe(
      undefined,
    );
  });

  it("knows the first week counted, and steps between weeks", () => {
    expect(firstWeek(weeks)).toBe("2026-12-20");
    expect(stepWeek("2026-12-27", -1)).toBe("2026-12-20");
    expect(stepWeek("2026-12-27", 1)).toBe("2027-01-03");
  });

  it("writes times and counts as the mock does", () => {
    expect(
      [0, 45 * MIN, 400 * MIN, 1_800 * MIN, 360 * MIN].map(duration),
    ).toEqual(["0 min", "45 min", "6 h 40 min", "1 d 6 h", "6 h"]);
    expect([950, 42_000, 1_040_000, 33_100_000].map(tokenCount)).toEqual([
      "950",
      "42 k",
      "1.04 M",
      "33.1 M",
    ]);
  });
});
