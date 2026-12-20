import { describe, expect, it } from "@jest/globals";
import { assign } from "../../../src/gate/boxes.js";
import {
  expectedStart,
  GATE_DEFAULTS,
  grants,
  releaseWaitsFor,
  type GateEntry,
} from "../../../src/gate/rules.js";

const at = (hhmmss: string) => Date.parse(`2026-12-19T${hhmmss}Z`);
const entry = (
  id: string,
  kind: "browser" | "cpu",
  asked: string,
  o: {
    granted?: string;
    release?: boolean;
    box?: string;
    passes?: number;
    yieldsTo?: string;
  } = {},
): GateEntry => ({
  id,
  kind,
  who: id,
  label: id,
  pid: 1,
  askedAt: new Date(at(asked)).toISOString(),
  estimateMin: 4,
  ...(o.granted ? { grantedAt: new Date(at(o.granted)).toISOString() } : {}),
  ...(o.release ? { priority: { for: "release" as const, reason: "r" } } : {}),
  ...(o.box ? { box: o.box } : {}),
  ...(o.passes ? { mcp: { install: "i", passes: o.passes } } : {}),
  ...(o.yieldsTo
    ? { yields: [{ to: o.yieldsTo, at: new Date(at(asked)).toISOString() }] }
    : {}),
});

describe("issue 3246: the 2026-12-19 entries", () => {
  const rel = entry("rel", "browser", "19:29:33", { release: true });
  const old = entry("old", "cpu", "17:00:00");

  it("no new cpu run starts while the release run waits, however early it asked", () => {
    const going = entry("c0", "cpu", "19:00:00", { granted: "19:00:00" });
    for (const now of ["19:30:00", "19:50:49"]) {
      expect(grants([going, old, rel], GATE_DEFAULTS, at(now))).toEqual([]);
      expect(assign([going, old, rel], GATE_DEFAULTS, at(now))).toEqual([]);
    }
    expect(grants([old, rel], GATE_DEFAULTS, at("19:30:00"))).toEqual(["rel"]);
  });

  it("a browser run on a test box does not hold back a local release browser run", () => {
    const q = [
      entry("boxed", "browser", "19:44:00", {
        granted: "19:45:49",
        box: "mini",
      }),
      rel,
    ];
    expect(grants(q, GATE_DEFAULTS, at("19:46:00"))).toEqual(["rel"]);
    expect(assign(q, GATE_DEFAULTS, at("19:46:00"))).toEqual([{ id: "rel" }]);
  });

  it("when the release run ends or is withdrawn, held cpu runs start at once, oldest first", () => {
    const newer = entry("newer", "cpu", "19:40:00");
    const holding = { ...rel, grantedAt: new Date(at("19:41:00")).toISOString() };
    expect(grants([holding, newer, old], GATE_DEFAULTS, at("19:42:00"))).toEqual(
      [],
    );
    expect(grants([newer, old], GATE_DEFAULTS, at("19:45:00"))).toEqual([
      "old",
      "newer",
    ]);
  });

  it("names the runs a waiting release run waits for, and when they end", () => {
    const going = entry("c0", "cpu", "19:00:00", { granted: "19:29:00" });
    const q = [going, rel];
    const end = at("19:33:00");
    expect(releaseWaitsFor(q, "rel", GATE_DEFAULTS, at("19:30:00"))).toEqual({
      ids: ["c0"],
      at: end,
    });
    expect(expectedStart(q, "rel", at("19:30:00"), GATE_DEFAULTS)).toBe(end);
  });

  it("a release cpu run that asked first starts before a later release browser run", () => {
    const first = entry("relcpu", "cpu", "19:00:00", { release: true });
    expect(grants([first, rel], GATE_DEFAULTS, at("19:30:00"))).toEqual([
      "relcpu",
    ]);
  });

  it("a release browser run nobody claimed, back in its normal place, holds no earlier cpu run", () => {
    const plain = entry("plain", "browser", "19:00:00", {
      granted: "19:29:00",
    });
    const unclaimed = entry("rel", "browser", "19:29:33", {
      release: true,
      passes: 5,
    });
    expect(
      grants([plain, unclaimed, old], GATE_DEFAULTS, at("19:30:00")),
    ).toEqual(["old"]);
  });

  it("a cpu run the release browser run yielded to starts", () => {
    const yielding = entry("rel", "browser", "19:29:33", {
      release: true,
      yieldsTo: "old",
    });
    const other = entry("other", "cpu", "17:30:00");
    expect(
      grants([yielding, old, other], GATE_DEFAULTS, at("19:30:00")),
    ).toEqual(["old"]);
  });
});
