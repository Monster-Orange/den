import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { GateStore, checkGatePatch } from "../../../src/gate/store.js";
import { GATE_DEFAULTS } from "../../../src/gate/rules.js";
import { gateView } from "../../../src/gate/view.js";

const T0 = Date.parse("2026-12-11T05:00:00Z");
const MINUTE = 60_000;
const tmps: string[] = [];
afterEach(() => {
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-gate2512-"));
  tmps.push(dir);
  const m = { now: T0, swap: 16, free: 55 };
  const store = new GateStore({
    platform: "linux",
    dir,
    now: () => m.now,
    alive: () => true,
    load: () => 0,
    cores: () => 18,
    free: () => m.free,
    swap: () => m.swap,
    vms: () => null,
  });
  const c = checkGatePatch({ cpu_slots: 4 });
  if (c.ok) store.writeSettings(c.patch);
  const ask = (id: string, release = false) =>
    store.ask({
      kind: "cpu",
      who: "den · a person",
      label: id,
      pid: 1,
      estimateMin: 5,
      ...(release ? { priority: { reason: "release" } } : {}),
    });
  const held = (id: string) =>
    gateView(store, m.now).slots.find((s) => s.id === id)?.swapHold;
  return { store, m, ask, held };
}

describe("the swap hold needs real pressure (issue 2512)", () => {
  it("defaults: 2 GB grown within 300 seconds", () => {
    expect(GATE_DEFAULTS.swapGrowGb).toBe(2);
    expect(GATE_DEFAULTS.swapGrowWindowSeconds).toBe(300);
  });

  it("16 GB of swap, flat, 55% free, one local run going: the next one starts", () => {
    const { m, ask } = setup();
    expect(ask("a").grantedAt).toBeDefined();
    m.now += MINUTE;
    expect(ask("b").grantedAt).toBeDefined();
  });

  it("swap that grew by more than the set amount holds, and the view says why", () => {
    const { m, ask, held } = setup();
    ask("a");
    m.now += MINUTE;
    m.swap = 19;
    const b = ask("b");
    expect(b.grantedAt).toBeUndefined();
    expect(held(b.id)).toEqual({
      usedGb: 19,
      limitGb: 8,
      cause: "growing",
      grewGb: 3,
      windowSeconds: 300,
    });
  });

  it("the hold ends once swap has been flat for the window", () => {
    const { store, m, ask } = setup();
    ask("a");
    m.now += MINUTE;
    m.swap = 19;
    const b = ask("b");
    m.now += 6 * MINUTE;
    expect(store.get(b.id)?.grantedAt).toBeDefined();
  });

  it("free memory under the minimum still holds, and the view says why", () => {
    const { m, ask, held } = setup();
    ask("a");
    m.free = 5;
    const b = ask("b");
    expect(b.grantedAt).toBeUndefined();
    expect(held(b.id)).toMatchObject({ cause: "memory-low", usedGb: 16 });
  });

  it("a release-priority run passes a swap-only hold", () => {
    const { m, ask } = setup();
    ask("a");
    m.now += MINUTE;
    m.swap = 19;
    expect(ask("b").grantedAt).toBeUndefined();
    expect(ask("c", true).grantedAt).toBeDefined();
  });

  it("a release-priority run does not pass a low-memory hold", () => {
    const { m, ask } = setup();
    ask("a");
    m.free = 5;
    expect(ask("c", true).grantedAt).toBeUndefined();
  });

  it("both are settings", () => {
    expect(checkGatePatch({ swap_grow_gb: 4 }).ok).toBe(true);
    expect(checkGatePatch({ swap_grow_window_seconds: 120 }).ok).toBe(true);
    expect(checkGatePatch({ swap_grow_gb: -1 }).ok).toBe(false);
    expect(checkGatePatch({ swap_grow_window_seconds: 0 }).ok).toBe(false);
  });
});
