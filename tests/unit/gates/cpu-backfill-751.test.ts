import { describe, expect, it } from "@jest/globals";
import { assign } from "../../../src/gate/boxes.js";
import { readClasses } from "../../../src/gate/classes.js";
import {
  GATE_DEFAULTS,
  expectedStart,
  grants,
  queueOrder,
  queuePlace,
  type GateEntry,
} from "../../../src/gate/rules.js";

const T0 = Date.parse("2026-11-20T06:00:00Z");
const iso = (min: number) => new Date(T0 + min * 60_000).toISOString();
const at = (min: number) => T0 + min * 60_000;
const entry = (
  id: string,
  kind: "browser" | "cpu",
  askedMin: number,
  o: Partial<GateEntry> & {
    granted?: number;
    reason?: string;
    estimate?: number;
  } = {},
): GateEntry => {
  const { granted, reason, estimate, ...rest } = o;
  return {
    id,
    kind,
    who: id,
    label: id,
    pid: 1,
    askedAt: iso(askedMin),
    estimateMin: estimate ?? 10,
    ...(granted !== undefined ? { grantedAt: iso(granted) } : {}),
    ...(reason ? { priority: { for: "release" as const, reason } } : {}),
    ...rest,
  };
};
const ids = (es: GateEntry[]) => es.map((e) => e.id);
const ALONE = { ...GATE_DEFAULTS, cpuSlotsBesideBrowser: 0 };

describe("issue 751 rule 1: cpu and browser wait in separate lines", () => {
  const q = [
    entry("h", "browser", 0, { granted: 0, estimate: 60 }),
    entry("b1", "browser", 1, { estimate: 60 }),
    entry("b2", "browser", 2, { estimate: 60 }),
    entry("b3", "browser", 3, { estimate: 60 }),
    entry("c", "cpu", 4, { estimate: 5 }),
  ];

  it("a cpu waiter asked after three browser waiters is first in its line", () => {
    const busy = [entry("x", "cpu", 0, { granted: 0 }), ...q];
    const full = [entry("y", "cpu", 0, { granted: 0 }), ...busy];
    expect(queuePlace(full, "c", GATE_DEFAULTS, at(5))).toBe(1);
    expect(queuePlace(full, "b1", GATE_DEFAULTS, at(5))).toBe(1);
    expect(queuePlace(full, "b3", GATE_DEFAULTS, at(5))).toBe(3);
    expect(expectedStart(full, "c", at(5), GATE_DEFAULTS)).toBe(at(10));
  });

  it("a browser waiter is never behind a cpu waiter", () => {
    const es = [
      entry("c1", "cpu", 0, { granted: 0 }),
      entry("c2", "cpu", 0, { granted: 0 }),
      entry("c3", "cpu", 1),
      entry("b", "browser", 2),
    ];
    expect(queuePlace(es, "b", GATE_DEFAULTS, at(3))).toBe(1);
    expect(grants(es, GATE_DEFAULTS, at(3))).toEqual(["b"]);
  });

  it("a waiting browser run never stops a cpu grant", () => {
    expect(grants(q, GATE_DEFAULTS, at(5))).toEqual(["c"]);
  });
});

describe("issue 751 rule 2: cpu runs beside a browser holder", () => {
  const q = [
    entry("h", "browser", 0, { granted: 0 }),
    entry("c1", "cpu", 1),
    entry("c2", "cpu", 2),
    entry("c3", "cpu", 3),
  ];

  it("up to cpu_slots_beside_browser (default 2) run beside it", () => {
    expect(GATE_DEFAULTS.cpuSlotsBesideBrowser).toBe(2);
    const wide = { ...GATE_DEFAULTS, cpuSlots: 4 };
    expect(grants(q, wide, at(5))).toEqual(["c1", "c2"]);
    expect(grants(q.slice(1), wide, at(5))).toEqual(["c1", "c2", "c3"]);
    expect(grants(q, { ...wide, cpuSlotsBesideBrowser: 3 }, at(5))).toEqual([
      "c1",
      "c2",
      "c3",
    ]);
    expect(grants(q, GATE_DEFAULTS, at(5))).toEqual(["c1", "c2"]);
  });

  it("at 0, a browser run runs alone, as before", () => {
    expect(grants(q, ALONE, at(5))).toEqual([]);
    const es = [
      entry("c1", "cpu", 0, { granted: 0 }),
      entry("b", "browser", 1),
      entry("c2", "cpu", 2),
    ];
    expect(grants(es, ALONE, at(3))).toEqual([]);
    expect(grants(es.slice(1), ALONE, at(4))).toEqual(["b"]);
    expect(grants(es, GATE_DEFAULTS, at(3))).toEqual(["b", "c2"]);
  });

  it("a browser holder on a test box takes a cpu slot here, not this machine's browser slot (issue 2948)", () => {
    const es = [
      entry("h", "browser", 0, { granted: 0, box: "box1" }),
      entry("c1", "cpu", 1),
      entry("c2", "cpu", 2),
      entry("b", "browser", 3),
    ];
    expect(grants(es, ALONE, at(5))).toEqual(["c1"]);
    expect(grants([es[0]!, es[3]!], GATE_DEFAULTS, at(5))).toEqual(["b"]);
    expect(grants([es[0]!, es[3]!], ALONE, at(5))).toEqual([]);
    const box = [{ name: "box1", slots: 1, open: true }];
    expect(assign(es, ALONE, at(5), box)).toEqual([{ id: "c1" }]);
    const local = [entry("h", "browser", 0, { granted: 0 }), es[1]!];
    expect(assign(local, ALONE, at(5), box)).toEqual([]);
  });
});

describe("issue 751 rule 3: release priority passes every plain waiter", () => {
  it("whatever their wait; the pass limit defaults to 0", () => {
    expect(GATE_DEFAULTS.priorityPassLimitMinutes).toBe(0);
    const es = [
      entry("h", "browser", 0, { granted: 0 }),
      entry("old", "browser", 1),
      entry("p", "browser", 200, { reason: "the person waits" }),
    ];
    expect(ids(queueOrder(es, GATE_DEFAULTS, at(201)))).toEqual(["p", "old"]);
    expect(
      ids(
        queueOrder(
          es,
          { ...GATE_DEFAULTS, priorityPassLimitMinutes: 60 },
          at(201),
        ),
      ),
    ).toEqual(["p", "old"]);
  });

  it("the pass limit applies only between release-priority runs", () => {
    const classes = readClasses("p0, p1", "top=p0, *=p1", undefined)!;
    const es = [
      entry("rel", "browser", 0, { reason: "first", project: "low" }),
      entry("hi", "browser", 10, { reason: "second", project: "top" }),
      entry("plain", "browser", 20, { project: "top" }),
    ];
    const s = { ...GATE_DEFAULTS, classes };
    expect(ids(queueOrder(es, s, at(100)))).toEqual(["hi", "rel", "plain"]);
    const lim = { ...s, priorityPassLimitMinutes: 120 };
    expect(ids(queueOrder(es, lim, at(100)))).toEqual(["rel", "hi", "plain"]);
    const short = { ...s, priorityPassLimitMinutes: 60 };
    expect(ids(queueOrder(es, short, at(100)))).toEqual(["hi", "rel", "plain"]);
  });
});

describe("local_browser_slots: browser runs this machine holds at once", () => {
  const TWO = { ...GATE_DEFAULTS, localBrowserSlots: 2 };

  it("defaults to 1: one local browser run at a time, as before", () => {
    expect(GATE_DEFAULTS.localBrowserSlots).toBe(1);
    const es = [entry("b1", "browser", 0), entry("b2", "browser", 1)];
    expect(grants(es, GATE_DEFAULTS, at(2))).toEqual(["b1"]);
  });

  it("at 2, two local browser waiters start at once", () => {
    const es = [
      entry("b1", "browser", 0),
      entry("b2", "browser", 1),
      entry("b3", "browser", 2),
    ];
    expect(grants(es, TWO, at(3))).toEqual(["b1", "b2"]);
    expect(assign(es, TWO, at(3))).toEqual([{ id: "b1" }, { id: "b2" }]);
  });

  it("a browser holder on a test box doesn't use a local slot", () => {
    const es = [
      entry("h", "browser", 0, { granted: 0, box: "box1" }),
      entry("b1", "browser", 1),
      entry("b2", "browser", 2),
    ];
    expect(grants(es, TWO, at(3))).toEqual(["b1", "b2"]);
    const local = [entry("h", "browser", 0, { granted: 0 }), ...es.slice(1)];
    expect(grants(local, TWO, at(3))).toEqual(["b1"]);
  });

  it("the cpu beside cap is one total with two browser holders", () => {
    const es = [
      entry("h1", "browser", 0, { granted: 0 }),
      entry("h2", "browser", 0, { granted: 0 }),
      entry("c1", "cpu", 1),
      entry("c2", "cpu", 2),
      entry("c3", "cpu", 3),
    ];
    const s = { ...TWO, cpuSlots: 4 };
    expect(grants(es, s, at(4))).toEqual(["c1", "c2"]);
  });

  it("expectedStart spreads browser waiters over the local slots", () => {
    const es = [
      entry("h1", "browser", 0, { granted: 0, estimate: 30 }),
      entry("h2", "browser", 0, { granted: 0, estimate: 60 }),
      entry("b1", "browser", 1, { estimate: 10 }),
      entry("b2", "browser", 2, { estimate: 10 }),
    ];
    expect(expectedStart(es, "b1", at(5), TWO)).toBe(at(30));
    expect(expectedStart(es, "b2", at(5), TWO)).toBe(at(40));
    expect(expectedStart(es, "b2", at(5), GATE_DEFAULTS)).toBe(at(70));
  });
});
