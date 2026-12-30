import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { assign } from "../../../src/gate/boxes.js";
import {
  expectedStart,
  GATE_DEFAULTS,
  grants,
  releaseWaitsFor,
  type GateEntry,
} from "../../../src/gate/rules.js";
import { GateStore } from "../../../src/gate/store.js";
import { gateView } from "../../../src/gate/view.js";
import { slotLine } from "../../../src/gate/cli/gate-command.js";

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
    const holding = {
      ...rel,
      grantedAt: new Date(at("19:41:00")).toISOString(),
    };
    expect(
      grants([holding, newer, old], GATE_DEFAULTS, at("19:42:00")),
    ).toEqual([]);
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

describe("issue 3246: gate status says what a release run waits for", () => {
  it("names the cpu run going in the status line and in the view", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-gate3246-"));
    try {
      const now = at("19:30:00");
      const store = new GateStore({
        dir,
        alive: () => true,
        now: () => now,
        load: () => 0,
        cores: () => 8,
        free: () => null,
        swap: () => null,
      });
      const ask = { who: "w", pid: 1, estimateMin: 4 };
      const going = store.ask({ ...ask, kind: "cpu", label: "c" });
      const rel = store.ask({
        ...ask,
        kind: "browser",
        label: "r",
        priority: { reason: "r" },
      });
      const all = store.list();
      const waiting = all.find((e) => e.id === rel.id)!;
      expect(waiting.grantedAt).toBeUndefined();
      expect(slotLine(waiting, all, now, store.settings())).toContain(going.id);
      expect(
        gateView(store, now).slots.find((v) => v.id === rel.id)?.waitsFor,
      ).toEqual([going.id]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
