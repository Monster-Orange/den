import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { GateStore } from "../../../src/gate/store.js";
import { gateView } from "../../../src/gate/view.js";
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
const MIN = 60_000;
const INSTALL = "/x/den-state";

function rig(
  o: { notices?: boolean; atPrompt?: () => Promise<boolean> } = {},
) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-gate2754-"));
  tmps.push(dir);
  const box = { now: T0, busy: new Set<string>() };
  const store = new GateStore({
    platform: "linux",
    dir,
    now: () => box.now,
    alive: () => true,
    load: () => 0,
  });
  store.writeSettings({ cpu_slots: 1 });
  const landed: Delivery[] = [];
  const queued: Delivery[] = [];
  const n = new GateNotices({
    store: () => store,
    install: INSTALL,
    projectOf: () => "north",
    relay: (dv) => {
      (box.busy.has(dv.agent) ? queued : landed).push(dv);
      return Promise.resolve(true);
    },
    bell: () => {},
    now: () => box.now,
    ...(o.notices === false
      ? {}
      : {
          atPrompt:
            o.atPrompt ??
            ((a: string) => Promise.resolve(!box.busy.has(a))),
        }),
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
  const events = (id: string, event: string) =>
    store.events().filter((r) => r.id === id && r.event === event);
  return { box, store, n, landed, queued, pass, mcp, holder, events };
}

describe("an MCP ask whose agent is busy (issue 2754)", () => {
  it("isn't granted and passed on unheard; others go ahead; it is granted and told at its prompt", async () => {
    const t = rig();
    const held = t.holder();
    const mine = t.mcp("coder");
    const next = t.mcp("other");
    t.box.busy.add("coder");
    await t.pass(1);
    t.store.release(held.id);
    await t.pass(20);
    expect(t.events(mine.id, "passed-unclaimed")).toEqual([]);
    expect(t.events(mine.id, "granted")).toEqual([]);
    expect(t.store.get(next.id)?.grantedAt).toBeDefined();
    t.store.release(next.id);
    t.box.busy.delete("coder");
    await t.pass(1);
    expect(t.store.get(mine.id)?.grantedAt).toBeDefined();
    expect(
      t.landed.filter((d) => d.id.startsWith(`${EMBED_PREFIX}gate-${mine.id}-granted`)),
    ).toHaveLength(1);
  });

  it("asking with its id while busy claims a free slot at once", async () => {
    const t = rig();
    const held = t.holder();
    const mine = t.mcp("coder");
    t.box.busy.add("coder");
    await t.pass(1);
    t.store.release(held.id);
    const got = t.store.renewMcp(mine.id);
    expect(got?.grantedAt).toBeDefined();
    expect(got?.mcp?.claimBy).toBeUndefined();
  });

  it("is granted as before once nobody has said for 2 minutes that it is busy", async () => {
    const t = rig();
    const held = t.holder();
    const mine = t.mcp("coder");
    t.box.busy.add("coder");
    await t.pass(1);
    t.store.release(held.id);
    t.box.now += 3 * MIN;
    expect(t.store.get(mine.id)?.grantedAt).toBeDefined();
  });

  it("is granted when the prompt check itself fails", async () => {
    const t = rig({ atPrompt: () => Promise.reject(new Error("no server")) });
    const held = t.holder();
    const mine = t.mcp("coder");
    await t.pass(1);
    t.store.release(held.id);
    await t.pass(1);
    expect(t.store.get(mine.id)?.grantedAt).toBeDefined();
  });

  it("isn't someone in line: an unclaimed slot isn't passed on for it", async () => {
    const t = rig();
    const held = t.holder();
    const mine = t.mcp("coder");
    t.store.release(held.id);
    t.mcp("other");
    t.box.busy.add("other");
    await t.pass(10);
    expect(t.events(mine.id, "granted")).toHaveLength(1);
    expect(t.store.get(mine.id)?.mcp?.passes).toBeUndefined();
    expect(t.events(mine.id, "passed-unclaimed")).toEqual([]);
  });
});

describe("an MCP ask passed again and again (issue 2754)", () => {
  it("after 3 passes: one notice, and status shows the first ask and the count", async () => {
    const t = rig({ notices: false });
    const held = t.holder();
    const mine = t.mcp("coder");
    const first = mine.askedAt;
    t.mcp("other");
    t.store.release(held.id);
    for (let round = 0; round < 12; round++) {
      await t.pass(4);
      for (const e of t.store.list())
        if (e.grantedAt && e.id !== mine.id) t.store.renewMcp(e.id);
      for (const e of t.store.list())
        if (e.grantedAt && e.id !== mine.id) {
          t.store.release(e.id);
          t.mcp("other");
        }
    }
    expect(t.events(mine.id, "passed-unclaimed").length).toBeGreaterThan(3);
    expect(
      t.landed.filter((d) => d.id === `${EMBED_PREFIX}gate-passes-${mine.id}`),
    ).toHaveLength(1);
    const view = gateView(t.store).slots.find((s) => s.id === mine.id);
    expect(view).toMatchObject({
      passes: t.events(mine.id, "passed-unclaimed").length,
      firstAskedAt: first,
    });
  });
});
