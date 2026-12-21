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

const T0 = Date.parse("2026-12-15T04:00:00Z");
const INSTALL = "/x/den-state";

function rig() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-gate2845-"));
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
  const mcp = (agent: string) =>
    store.ask({
      kind: "cpu",
      who: agent,
      label: "tests",
      pid: 4242,
      estimateMin: 60,
      agent: true,
      actor: `agent:${agent}`,
      mcp: { install: INSTALL },
    });
  const holder = () =>
    store.ask({
      kind: "cpu",
      who: "a person",
      label: "holder",
      pid: 7,
      estimateMin: 60,
    });
  const about = (id: string) =>
    landed.filter((d) => d.id.startsWith(`${EMBED_PREFIX}gate-${id}-`));
  return { box, store, n, landed, pass, mcp, holder, about };
}

describe("a gate notice that stopped being true is not typed (issue 2845)", () => {
  it("a grant notice held back while the agent was busy is dropped when the slot is released", async () => {
    const t = rig();
    const held = t.holder();
    const mine = t.mcp("coder");
    t.box.held.add("coder");
    await t.pass(1);
    t.store.release(held.id);
    await t.pass(1);
    t.store.release(mine.id);
    t.box.held.clear();
    await t.pass(5);
    expect(t.about(mine.id)).toEqual([]);
  });

  it("a grant notice is dropped when the slot was claimed meanwhile", async () => {
    const t = rig();
    const held = t.holder();
    const mine = t.mcp("coder");
    t.box.held.add("coder");
    await t.pass(1);
    t.store.release(held.id);
    await t.pass(1);
    expect(t.store.renewMcp(mine.id)?.mcp?.claimBy).toBeUndefined();
    t.box.held.clear();
    await t.pass(1);
    expect(t.about(mine.id)).toEqual([]);
  });

  it("of a passed-on and a granted notice for one slot, only the granted one is told", async () => {
    const t = rig();
    const held = t.holder();
    const mine = t.mcp("coder");
    const other = t.mcp("other");
    await t.pass(1);
    t.box.held.add("coder");
    t.store.release(held.id);
    await t.pass(5);
    t.store.release(other.id);
    await t.pass(1);
    t.box.held.clear();
    await t.pass(1);
    const told = t.about(mine.id);
    expect(told.map((d) => d.id.includes("-granted-"))).toEqual([true]);
  });

  it("a passed-on notice is dropped when the ask was released", async () => {
    const t = rig();
    const held = t.holder();
    const mine = t.mcp("coder");
    const other = t.mcp("other");
    await t.pass(1);
    t.box.held.add("coder");
    t.store.release(held.id);
    await t.pass(5);
    t.store.release(mine.id);
    t.store.release(other.id);
    t.box.held.clear();
    await t.pass(3);
    expect(t.about(mine.id)).toEqual([]);
  });

  it("a notice that is still true is told once, though many were queued for the slot", async () => {
    const t = rig();
    const held = t.holder();
    const mine = t.mcp("coder");
    const other = t.mcp("other");
    await t.pass(1);
    t.box.held.add("coder");
    t.store.release(held.id);
    await t.pass(5);
    t.store.release(other.id);
    await t.pass(1);
    expect(t.store.get(mine.id)?.grantedAt).toBeDefined();
    t.box.held.clear();
    await t.pass(1);
    expect(t.about(mine.id)).toHaveLength(1);
  });

  it("an overrun notice for a slot that a finished gate run released is not typed, to the agent or its lead", async () => {
    const t = rig();
    const mine = t.mcp("coder");
    t.store.release(mine.id);
    t.box.held.add("coder");
    await t.pass(70);
    t.box.held.clear();
    await t.pass(3);
    expect(t.landed.filter((d) => d.id.includes("gate-overrun-"))).toEqual([]);
  });
});

describe("a gate notice delivered late says so (issue 2845)", () => {
  it("keeps what it said and adds how old it is", async () => {
    const ontime = rig();
    ontime.store.writeSettings({ cpu_slots: 1, claim_minutes: 30 });
    const h1 = ontime.holder();
    const a = ontime.mcp("coder");
    await ontime.pass(1);
    ontime.store.release(h1.id);
    await ontime.pass(1);
    const first = ontime.about(a.id)[0];

    const late = rig();
    late.store.writeSettings({ cpu_slots: 1, claim_minutes: 30 });
    const h2 = late.holder();
    const b = late.mcp("coder");
    await late.pass(1);
    late.box.held.add("coder");
    late.store.release(h2.id);
    await late.pass(1);
    late.box.held.clear();
    late.box.now += 8 * 60_000;
    await late.n.tick();
    const second = late.about(b.id)[0];

    if (!first || !second)
      throw new Error("both notices should have been told");
    expect(second.createdAt).toBe(first.createdAt);
    const slotless = (text: string) => text.replace(/cpu-[0-9a-f]+/g, "slot");
    const before = slotless(first.text ?? "");
    const after = slotless(second.text ?? "");
    expect(after.length).toBeGreaterThan(before.length);
    expect(after.startsWith(before)).toBe(true);
  });

  it("adds nothing to a notice delivered at once", async () => {
    const t = rig();
    const held = t.holder();
    const mine = t.mcp("coder");
    await t.pass(1);
    t.store.release(held.id);
    await t.pass(1);
    const [only] = t.about(mine.id);
    expect(only?.text).toContain(mine.id);
  });
});
