import { describe, expect, it } from "@jest/globals";
import {
  GATE_DEFAULTS,
  grants,
  priorityIds,
  queueOrder,
  type GateEntry,
} from "../../../src/gate/rules.js";
import { PASS_NOTICE_AFTER } from "../../../src/gate/mcp-wait.js";

const T0 = Date.parse("2026-12-17T01:00:00Z");
const iso = (min: number) => new Date(T0 + min * 60_000).toISOString();
const at = (min: number) => T0 + min * 60_000;
const entry = (
  id: string,
  kind: "browser" | "cpu",
  askedMin: number,
  o: { granted?: number; priority?: boolean; passes?: number } = {},
): GateEntry => ({
  id,
  kind,
  who: id,
  label: id,
  pid: 1,
  askedAt: iso(askedMin),
  estimateMin: 10,
  ...(o.granted !== undefined ? { grantedAt: iso(o.granted) } : {}),
  ...(o.priority
    ? { priority: { for: "release" as const, reason: "the person waits" } }
    : {}),
  ...(o.passes !== undefined
    ? { mcp: { install: "x", passes: o.passes, firstAskedAt: iso(0) } }
    : {}),
});
const ids = (es: GateEntry[]) => es.map((e) => e.id);

const full = (kind: "browser" | "cpu") =>
  kind === "cpu"
    ? [
        entry("h1", "cpu", 0, { granted: 0 }),
        entry("h2", "cpu", 0, { granted: 0 }),
      ]
    : [entry("h1", "browser", 0, { granted: 0 })];

describe("an unclaimed priority ask stops outranking the line (issue 3016)", () => {
  it.each(["browser", "cpu"] as const)(
    "a %s ask passed unclaimed the notice count of times goes behind an older waiter",
    (kind) => {
      const q = [
        ...full(kind),
        entry("older", kind, 1),
        entry("p", kind, 10, { priority: true, passes: PASS_NOTICE_AFTER }),
      ];
      expect(
        ids(
          queueOrder(q, GATE_DEFAULTS, at(11)).filter((e) => e.kind === kind),
        ),
      ).toEqual(["older", "p"]);
      expect([...priorityIds(q)]).toEqual([]);
    },
  );

  it.each(["browser", "cpu"] as const)(
    "the next free %s slot goes to the older waiter, not the unclaimed ask",
    (kind) => {
      const held = full(kind).slice(1);
      const q = [
        ...held,
        entry("older", kind, 1),
        entry("p", kind, 10, {
          priority: true,
          passes: PASS_NOTICE_AFTER + 40,
        }),
      ];
      expect(grants(q, GATE_DEFAULTS, at(11))[0]).toBe("older");
    },
  );

  it.each(["browser", "cpu"] as const)(
    "a %s ask passed fewer times than that still goes first",
    (kind) => {
      const q = [
        ...full(kind),
        entry("older", kind, 1),
        entry("p", kind, 10, { priority: true, passes: PASS_NOTICE_AFTER - 1 }),
      ];
      expect(
        ids(
          queueOrder(q, GATE_DEFAULTS, at(11)).filter((e) => e.kind === kind),
        ),
      ).toEqual(["p", "older"]);
      expect([...priorityIds(q)]).toEqual(["p"]);
    },
  );

  it("a priority ask never passed still goes first", () => {
    const q = [
      ...full("cpu"),
      entry("older", "cpu", 1),
      entry("p", "cpu", 10, { priority: true }),
    ];
    expect(ids(queueOrder(q, GATE_DEFAULTS, at(11)))).toEqual(["p", "older"]);
  });

  it("a second priority ask is no longer held back by the unclaimed first", () => {
    const q = [
      ...full("cpu"),
      entry("p1", "cpu", 2, { priority: true, passes: PASS_NOTICE_AFTER }),
      entry("p2", "cpu", 10, { priority: true }),
    ];
    expect([...priorityIds(q)]).toEqual(["p2"]);
    expect(ids(queueOrder(q, GATE_DEFAULTS, at(11)))[0]).toBe("p2");
  });
});
