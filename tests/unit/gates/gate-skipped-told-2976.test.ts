import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { GateStore } from "../../../src/gate/store.js";
import { gateView } from "../../../src/gate/view.js";
import { GateNotices } from "../../../src/gate/gate-notices.js";
import { agentSlots, slotView } from "../../../src/mcp/tool-context.js";

const tmps: string[] = [];
afterEach(() => {
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

const INSTALL = "/x/den-state";

function rig(o: { tells?: boolean } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-gate2976-"));
  tmps.push(dir);
  const box = { now: Date.now(), away: true };
  const store = new GateStore({
    platform: "linux",
    dir,
    now: () => box.now,
    alive: () => true,
    load: () => 0,
  });
  store.writeSettings({ cpu_slots: 1 });
  const told: { agent: string; text: string; id: string }[] = [];
  const relayed: string[] = [];
  const n = new GateNotices({
    store: () => store,
    install: INSTALL,
    projectOf: () => "north",
    relay: (dv) => {
      relayed.push(dv.id);
      return Promise.resolve(true);
    },
    bell: () => {},
    now: () => box.now,
    atPrompt: () => Promise.resolve(!box.away),
    awayWhy: () => "draft",
    tell: (agent, text, id) => {
      told.push({ agent, text, id });
      return Promise.resolve(o.tells !== false);
    },
  });
  n.start();
  const pass = async (minutes: number) => {
    for (let i = 0; i < minutes * 2; i++) {
      box.now += 30_000;
      await n.tick();
    }
  };
  const held = store.ask({
    kind: "cpu",
    who: "a person",
    label: "holder",
    pid: 7,
    estimateMin: 600,
  });
  const mine = store.ask({
    kind: "cpu",
    who: "coder",
    label: "tests",
    pid: 4242,
    estimateMin: 60,
    agent: true,
    actor: "agent:coder",
    mcp: { install: INSTALL },
  });
  return { box, store, told, relayed, pass, mine, held };
}

const skipped = (ids: string[]) => ids.filter((i) => i.includes("skipped"));

describe("issue 2976: an ask skipped for a long time", () => {
  it("tells its agent why, once", async () => {
    const t = rig();
    await t.pass(9);
    expect(t.told).toEqual([]);
    await t.pass(30);
    expect(t.told).toHaveLength(1);
    expect(t.told[0]).toMatchObject({
      agent: "coder",
      id: `gate-skipped-${t.mine.id}`,
    });
    expect(t.told[0].text).toContain(t.mine.id);
    expect(t.told[0].text).toContain("draft");
    expect(skipped(t.relayed)).toEqual([]);
  });

  it("relays the notice when it can't be sent", async () => {
    const t = rig({ tells: false });
    await t.pass(30);
    expect(skipped(t.relayed)).toHaveLength(1);
  });

  it("starts its count again after the agent was back", async () => {
    const t = rig();
    await t.pass(6);
    t.box.away = false;
    await t.pass(1);
    t.box.away = true;
    await t.pass(6);
    expect(t.told).toEqual([]);
    expect(t.store.get(t.mine.id)?.grantedAt).toBeUndefined();
  });

  it("shows why and no expected start while skipped; the page view keeps its start", async () => {
    const t = rig();
    await t.pass(1);
    const mine = slotView(t.store, t.mine.id) as Record<string, unknown>;
    expect(mine.waitingForPrompt).toBe(true);
    expect(mine.waitingWhy).toBe("draft");
    expect(mine).not.toHaveProperty("expectedStart");
    const listed = agentSlots(gateView(t.store)).slots.find(
      (s) => s.id === t.mine.id,
    );
    expect(listed).not.toHaveProperty("expectedStart");
    expect(
      gateView(t.store).slots.find((s) => s.id === t.mine.id),
    ).toHaveProperty("expectedStart");
  });

  it("shows the start again once the agent is back", async () => {
    const t = rig();
    await t.pass(1);
    t.box.away = false;
    await t.pass(1);
    expect(slotView(t.store, t.mine.id)).toHaveProperty("expectedStart");
    expect(t.store.get(t.mine.id)?.grantedAt).toBeUndefined();
  });
});
