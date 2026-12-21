import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { GateStore } from "../../../src/gate/store.js";
import { GateNotices } from "../../../src/gate/gate-notices.js";
import {
  EMBED_PREFIX,
  type Delivery,
} from "../../../src/hub-link/hub-delivery.js";

const tmps: string[] = [];
afterEach(() => {
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

const T0 = Date.parse("2026-12-14T16:00:00Z");
const INSTALL = "/x/den-state";

function rig(o: { lead?: string } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-gate2843-"));
  tmps.push(dir);
  const box = { now: T0, held: new Set<string>() };
  const store = new GateStore({
    platform: "linux",
    dir,
    now: () => box.now,
    alive: () => true,
    load: () => 0,
  });
  store.writeSettings({ cpu_slots: 1 });
  const landed: Delivery[] = [];
  const n = new GateNotices({
    store: () => store,
    install: INSTALL,
    projectOf: () => "north",
    leadOf: o.lead ? () => Promise.resolve(o.lead!) : undefined,
    relay: (dv) => {
      if (box.held.has(dv.agent)) return Promise.resolve(false);
      landed.push(dv);
      return Promise.resolve(true);
    },
    bell: () => {},
    now: () => box.now,
  });
  n.start();
  const pass = async (minutes: number) => {
    for (let i = 0; i < minutes * 2; i++) {
      box.now += 30_000;
      await n.tick();
    }
  };
  const slot = (agent: string) =>
    store.ask({
      kind: "cpu",
      who: agent,
      label: "tests",
      pid: 4242,
      estimateMin: 8,
      agent: true,
      actor: `agent:${agent}`,
      mcp: { install: INSTALL },
    });
  const overrun = (id: string) =>
    landed.filter((d) => d.id.startsWith(`${EMBED_PREFIX}gate-overrun-`) && d.id.includes(id));
  return { box, store, n, landed, pass, slot, overrun };
}

describe("a gate overrun notice for a slot that is released (issue 2843)", () => {
  it("is told once while the slot runs on", async () => {
    const t = rig();
    const mine = t.slot("coder");
    await t.pass(40);
    expect(t.overrun(mine.id)).toHaveLength(1);
  });

  it("is not typed later, when the agent was busy at the time and the slot is gone by the time it is free", async () => {
    const t = rig();
    const mine = t.slot("coder");
    t.box.held.add("coder");
    await t.pass(20);
    expect(t.overrun(mine.id)).toEqual([]);
    t.store.release(mine.id);
    t.box.held.delete("coder");
    await t.pass(5);
    expect(t.overrun(mine.id)).toEqual([]);
  });

  it("is still told after a busy spell when the slot is still held", async () => {
    const t = rig();
    const mine = t.slot("coder");
    t.box.held.add("coder");
    await t.pass(20);
    t.box.held.delete("coder");
    await t.pass(2);
    expect(t.overrun(mine.id)).toHaveLength(1);
  });

  it("is not told to the lead either once the slot is released", async () => {
    const t = rig({ lead: "boss" });
    const mine = t.slot("coder");
    t.box.held.add("coder");
    t.box.held.add("boss");
    await t.pass(20);
    t.store.release(mine.id);
    t.box.held.clear();
    await t.pass(5);
    expect(t.overrun(mine.id)).toEqual([]);
  });
});
