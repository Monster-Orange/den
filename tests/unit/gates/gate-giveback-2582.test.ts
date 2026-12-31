import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { GATE_DEFAULTS } from "../../../src/gate/rules.js";
import {
  GateStore,
  checkGatePatch,
  type GroupOps,
} from "../../../src/gate/store.js";
import { markOutput } from "../../../src/gate/slot-output.js";
import { GateNotices } from "../../../src/gate/gate-notices.js";
import type { Delivery } from "../../../src/hub-link/hub-delivery.js";

const tmps: string[] = [];
const OWN_PID = Object.getOwnPropertyDescriptor(process, "pid")!;
afterEach(() => {
  Object.defineProperty(process, "pid", OWN_PID);
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

const T0 = Date.parse("2026-12-13T16:00:00Z");
const MIN = 60_000;
const PGID = 7001;
const REC = {
  pgid: PGID,
  start: "1",
  members: [{ pid: PGID, start: "1" }],
} as unknown as NonNullable<ReturnType<GroupOps["record"]>>;

function rig(o: { idle?: boolean; lead?: string } = {}) {
  Object.defineProperty(process, "pid", { ...OWN_PID, value: PGID - 1 });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-gate2582-"));
  tmps.push(dir);
  const box = { now: T0, idle: o.idle ?? true };
  const signals: [number, string][] = [];
  const groups: GroupOps = {
    record: (pid) => (pid === PGID ? REC : null),
    state: () => ({ state: "ours", members: [PGID] }),
    signal: (g, s) => signals.push([g, s]),
    boot: () => 1000,
  };
  const store = new GateStore({
    platform: "linux",
    dir,
    now: () => box.now,
    alive: () => true,
    load: () => 0,
    groups,
  });
  const relayed: Delivery[] = [];
  const bells: Parameters<
    ConstructorParameters<typeof GateNotices>[0]["bell"]
  >[0][] = [];
  const audits: { id: string; code: string }[] = [];
  const n = new GateNotices({
    store: () => store,
    install: "/x/den-state",
    projectOf: (a) => (a === "stranger" ? null : "north"),
    relay: (dv) => {
      relayed.push(dv);
      return Promise.resolve(true);
    },
    bell: (b) => void bells.push(b),
    holderIdle: () => Promise.resolve(box.idle),
    leadOf: () => Promise.resolve(o.lead ?? null),
    audit: (a) => void audits.push(a),
    now: () => box.now,
  });
  n.start();
  const advance = (ms: number) => {
    box.now += ms;
  };
  return { dir, box, store, signals, n, relayed, bells, audits, advance };
}

type Rig = ReturnType<typeof rig>;

const run = (
  t: Rig,
  actor = "agent:coder",
  o: {
    tracked?: boolean;
    kind?: "browser" | "cpu";
    install?: string | null;
  } = {},
) => {
  const e = t.store.ask({
    kind: o.kind ?? "browser",
    who: `den · north · ${actor}`,
    label: "e2e suite",
    pid: 4242,
    estimateMin: 12,
    agent: true,
    actor,
    ...(o.install === null ? {} : { install: o.install ?? "/x/den-state" }),
  });
  if (t.store.get(e.id)?.grantedAt) {
    t.store.setRunPid(e.id, PGID, { group: PGID, cmd: "/usr/bin/node" });
    if (o.tracked !== false) markOutput(t.dir, e.id, t.box.now);
  }
  return e;
};

describe("a stopped holder's silent overrun slot is given back (issue 2582)", () => {
  it("past 2x the estimate and silent: freed, killed, the next in line starts", async () => {
    const t = rig();
    const held = run(t);
    const next = run(t, "agent:next");
    expect(t.store.get(next.id)?.grantedAt).toBeFalsy();
    t.advance(25 * MIN);
    await t.n.tick();
    expect(t.store.get(held.id)).toBeNull();
    expect(t.store.get(next.id)?.grantedAt).toBeTruthy();
    expect(t.signals).toEqual([[PGID, "SIGTERM"]]);
    t.advance((GATE_DEFAULTS.reapGraceSeconds + 1) * 1000);
    await t.n.tick();
    expect(t.signals).toContainEqual([PGID, "SIGKILL"]);
    expect(t.audits).toMatchObject([
      { id: held.id, code: "holder-stopped-overrun" },
    ]);
    expect(t.relayed.filter((d) => d.agent === "coder")).toHaveLength(1);
    expect(t.relayed[0]!.id).toContain(`gate-given-back-${held.id}`);
    expect(t.bells).toMatchObject([
      { kind: "service", msg: { key: "bell.m.gateGivenBack" } },
    ]);
  });

  it("a working holder past its estimate keeps the slot", async () => {
    const t = rig({ idle: false });
    const held = run(t);
    t.advance(60 * MIN);
    await t.n.tick();
    expect(t.store.get(held.id)?.grantedAt).toBeTruthy();
    expect(t.signals).toEqual([]);
  });

  it("not before 2x the estimate", async () => {
    const t = rig();
    const held = run(t);
    t.advance(23 * MIN);
    await t.n.tick();
    expect(t.store.get(held.id)?.grantedAt).toBeTruthy();
  });

  it("output inside the silent time keeps the slot; the Setting sets that time", async () => {
    const t = rig();
    const held = run(t);
    t.advance(30 * MIN);
    markOutput(t.dir, held.id, t.box.now - 5 * MIN);
    await t.n.tick();
    expect(t.store.get(held.id)?.grantedAt).toBeTruthy();
    t.store.writeSettings({ holder_silent_minutes: 4 });
    await t.n.tick();
    expect(t.store.get(held.id)).toBeNull();
  });

  it("a run whose output Den can't see is left alone", async () => {
    const t = rig();
    const held = run(t, "agent:coder", { tracked: false });
    t.advance(60 * MIN);
    await t.n.tick();
    expect(t.store.get(held.id)?.grantedAt).toBeTruthy();
  });

  it("an agent this install doesn't know keeps its slot", async () => {
    const t = rig();
    const held = run(t, "agent:stranger");
    t.advance(60 * MIN);
    await t.n.tick();
    expect(t.store.get(held.id)?.grantedAt).toBeTruthy();
  });

  it.each([
    ["another install's same-named agent", "/y/other-state"],
    ["an entry with no install recorded", null],
  ])("%s keeps its slot, its run not signalled", async (_name, install) => {
    const t = rig({ lead: "boss" });
    const held = run(t, "agent:coder", { install });
    t.advance(60 * MIN);
    await t.n.tick();
    expect(t.store.get(held.id)?.grantedAt).toBeDefined();
    expect(t.signals).toEqual([]);
    expect(t.audits).toEqual([]);
  });

  it("another install's overrun tells nobody here", async () => {
    const t = rig({ idle: false, lead: "boss" });
    run(t, "agent:coder", { install: "/y/other-state" });
    t.advance(60 * MIN);
    await t.n.tick();
    expect(t.relayed).toEqual([]);
  });

  it("the Setting: default 10, at least 1", () => {
    expect(GATE_DEFAULTS.holderSilentMinutes).toBe(10);
    expect(checkGatePatch({ holder_silent_minutes: 0 }).ok).toBe(false);
    expect(checkGatePatch({ holder_silent_minutes: 15 }).ok).toBe(true);
  });
});

describe("the overrun bell reaches the agent and its lead (issue 2640)", () => {
  it("one line each, naming the slot and the command", async () => {
    const t = rig({ idle: false, lead: "boss" });
    const held = run(t);
    t.advance(25 * MIN);
    await t.n.tick();
    await t.n.tick();
    expect(t.relayed.map((d) => d.agent).sort()).toEqual(["boss", "coder"]);
    for (const d of t.relayed) {
      expect(d.text).toContain(held.id);
      expect(d.text).toContain("node");
    }
  });
});
