import { describe, expect, it } from "@jest/globals";
import { assign } from "../../../src/gate/boxes.js";
import {
  GATE_DEFAULTS,
  grants,
  type GateEntry,
} from "../../../src/gate/rules.js";

const T0 = Date.parse("2026-12-14T03:00:00Z");
const iso = (min: number) => new Date(T0 + min * 60_000).toISOString();
const at = (min: number) => T0 + min * 60_000;
const entry = (
  id: string,
  kind: "browser" | "cpu",
  askedMin: number,
  o: {
    granted?: number;
    release?: boolean;
    box?: string;
    where?: string;
    boxesOnly?: boolean;
    est?: number;
  } = {},
): GateEntry => ({
  id,
  kind,
  who: id,
  label: id,
  pid: 1,
  askedAt: iso(askedMin),
  estimateMin: o.est ?? 10,
  ...(o.granted !== undefined ? { grantedAt: iso(o.granted) } : {}),
  ...(o.release ? { priority: { for: "release" as const, reason: "r" } } : {}),
  ...(o.box ? { box: o.box } : {}),
  ...(o.where ? { where: o.where } : {}),
  ...(o.boxesOnly ? { boxesOnly: true as const } : {}),
});

describe("issue 2695: a waiting release browser run is not starved by cpu runs", () => {
  it("while a plain browser run holds the browser slot, no new cpu run starts", () => {
    const q = [
      entry("plain", "browser", 0, { granted: 0 }),
      entry("rel", "browser", 1, { release: true }),
      entry("c1", "cpu", 2),
    ];
    expect(grants(q, GATE_DEFAULTS, at(3))).toEqual([]);
    expect(assign(q, GATE_DEFAULTS, at(3))).toEqual([]);
  });

  it("past release_pass_other_kind_minutes, older cpu asks wait too", () => {
    const q = [
      entry("c0", "cpu", 0, { granted: 0 }),
      entry("old", "cpu", 1),
      entry("rel", "browser", 2, { release: true }),
    ];
    expect(grants(q, GATE_DEFAULTS, at(40))).toEqual([]);
    expect(assign(q, GATE_DEFAULTS, at(40))).toEqual([]);
  });

  it("an older cpu ask waits at once too, so the release run starts first", () => {
    const q = [
      entry("old", "cpu", 0),
      entry("rel", "browser", 35, { release: true }),
    ];
    expect(grants(q, GATE_DEFAULTS, at(40))).toEqual(["rel"]);
  });

  it("cpu_slots_beside_release_browser still lets that many run", () => {
    const s = { ...GATE_DEFAULTS, cpuSlotsBesideReleaseBrowser: 1 };
    const q = [
      entry("plain", "browser", 0, { granted: 0 }),
      entry("rel", "browser", 1, { release: true }),
      entry("c1", "cpu", 2),
      entry("c2", "cpu", 3),
    ];
    expect(grants(q, s, at(4))).toEqual(["c1"]);
  });

  it("a release run that only runs on test boxes holds nothing here", () => {
    const q = [
      entry("old", "cpu", 1),
      entry("rel", "browser", 2, {
        release: true,
        where: "any",
        boxesOnly: true,
      }),
    ];
    expect(grants(q, GATE_DEFAULTS, at(40))).toEqual(["old"]);
  });

  it("a plain waiting browser run still lets cpu runs start", () => {
    const q = [
      entry("plain", "browser", 0, { granted: 0 }),
      entry("b2", "browser", 1),
      entry("c1", "cpu", 2),
    ];
    expect(grants(q, GATE_DEFAULTS, at(3))).toEqual(["c1"]);
  });

  it("a cpu run that ends before a long plain browser run frees the slot still starts", () => {
    const q = [
      entry("plain", "browser", 0, { granted: 0, est: 300 }),
      entry("rel", "browser", 1, { release: true }),
      entry("c1", "cpu", 2),
    ];
    for (const m of [3, 60, 180, 239])
      expect(grants(q, GATE_DEFAULTS, at(m))).toEqual(["c1"]);
    expect(assign(q, GATE_DEFAULTS, at(60))).toEqual([{ id: "c1" }]);
  });

  it("a cpu run that would still be running when that slot frees waits", () => {
    const q = [
      entry("plain", "browser", 0, { granted: 0, est: 300 }),
      entry("rel", "browser", 1, { release: true }),
      entry("c1", "cpu", 2),
    ];
    expect(grants(q, GATE_DEFAULTS, at(295))).toEqual([]);
    expect(grants(q, GATE_DEFAULTS, at(310))).toEqual([]);
  });

  it("past release_pass_other_kind_minutes, a cpu ask behind a long plain browser run still starts", () => {
    const q = [
      entry("plain", "browser", 0, { granted: 0, est: 300 }),
      entry("rel", "browser", 1, { release: true }),
      entry("rc", "cpu", 2, { release: true }),
    ];
    expect(grants(q, GATE_DEFAULTS, at(41))).toEqual(["rc"]);
  });
});
