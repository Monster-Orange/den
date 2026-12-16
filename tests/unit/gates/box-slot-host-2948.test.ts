import { afterEach, describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { type BoxProbe } from "../../../src/gate/boxes.js";
import { GateStore, checkGatePatch } from "../../../src/gate/store.js";
import { cmdGate, type GateDeps } from "../../../src/gate/cli/gate-command.js";
import { memoryHold, swapHold } from "../../../src/gate/rules.js";

const tmps: string[] = [];
afterEach(() => {
  jest.restoreAllMocks();
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});
const tmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-gate2948-"));
  tmps.push(d);
  return d;
};

const T0 = Date.parse("2026-12-16T12:00:00Z");

function storeWithBox(free: () => number = () => 60) {
  const probe: BoxProbe = () => Promise.resolve({ state: "open" });
  const store = new GateStore({
    platform: "linux",
    dir: tmp(),
    alive: () => true,
    now: () => T0,
    probe,
    load: () => 0,
    cores: () => 18,
    free,
  });
  store.setBox({
    name: "b1",
    ssh: "ci@b1.test",
    playwright: "ws://b1.test:3000",
    playwright_version: "1.48.0",
  });
  return store;
}

const boxSlot = async (s: GateStore) => {
  const asked = s.ask({
    kind: "browser",
    who: "load",
    label: "load",
    pid: process.pid,
    estimateMin: 5,
    where: "b1",
  });
  await s.checkBoxes();
  return s.get(asked.id)!;
};

function deps(store: GateStore) {
  const err: string[] = [];
  const ran: { cmd: string; env?: Record<string, string> }[] = [];
  let waits = 0;
  const d: GateDeps = {
    store,
    env: {},
    out: () => {},
    err: (l) => err.push(l),
    now: () => T0,
    sleep: () =>
      ++waits > 20 ? Promise.reject(new Error("waited")) : Promise.resolve(),
    exec: (cmd, _args, env) => {
      ran.push({ cmd, ...(env ? { env } : {}) });
      return { pid: 5151, kill: () => {}, done: Promise.resolve(0) };
    },
    every: () => () => {},
    onSignal: () => () => {},
    exit: () => {},
    pid: 4242,
    cwd: "/x/repo",
  };
  return { d, err, ran };
}

describe("a box slot's command runs on the gate host, so the host's accounting counts it (issue 2948)", () => {
  it("the held box slot is a granted slot on a box, with its command here", async () => {
    const s = storeWithBox();
    const h = await boxSlot(s);
    expect(h.grantedAt).toBeDefined();
    expect(h.box).toBe("b1");
  });

  it("it counts for the memory hold: low free memory holds a new ask", async () => {
    const s = storeWithBox();
    await boxSlot(s);
    expect(memoryHold(s.list(), s.settings(), 3)).toEqual({
      why: "memory",
      free: 3,
      limit: 10,
    });
  });

  it("it counts for the swap hold", async () => {
    const s = storeWithBox();
    await boxSlot(s);
    const hold = swapHold(s.list(), s.settings(), 20, { free: 3 });
    expect(hold?.cause).toBe("memory-low");
  });

  it("it takes a cpu slot here: with one cpu slot, a cpu ask waits behind it", async () => {
    const s = storeWithBox();
    const c = checkGatePatch({ cpu_slots: 1 });
    if (c.ok) s.writeSettings(c.patch);
    expect((await boxSlot(s)).grantedAt).toBeDefined();
    const cpu = s.ask({
      kind: "cpu",
      who: "c",
      label: "c",
      pid: process.pid,
      estimateMin: 5,
    });
    expect(cpu.grantedAt).toBeUndefined();
  });

  it("it does not take this machine's browser slot: a local browser ask still starts", async () => {
    const s = storeWithBox();
    await boxSlot(s);
    const local = s.ask({
      kind: "browser",
      who: "l",
      label: "l",
      pid: process.pid,
      estimateMin: 5,
      where: "local",
    });
    expect(local.grantedAt).toBeDefined();
  });

  it("a real browser run on a box (jest here) still takes the box and starts", async () => {
    const s = storeWithBox();
    const t = deps(s);
    const code = await cmdGate(
      [
        "run",
        "--kind",
        "browser",
        "--box",
        "b1",
        "--label",
        "e2e",
        "--pw-version",
        "1.48.0",
        "--base-url",
        "http://den.localhost:4100",
        "--",
        "npm",
        "test",
      ],
      t.d,
    );
    expect(code).toBe(0);
    expect(t.ran[0]!.env?.DEN_GATE_BOX).toBe("b1");
    expect(
      t.err.some((l) => l.includes("the command runs on this machine")),
    ).toBe(true);
  });
});

describe("a slot that names a box never falls back to this machine (issue 2948)", () => {
  it("the box gone from the settings when the slot is granted: the command does not run here", async () => {
    const s = storeWithBox();
    const real = s.boxes.bind(s);
    const get = s.get.bind(s);
    let gone = false;
    jest.spyOn(s, "get").mockImplementation((id) => {
      const e = get(id);
      if (e?.grantedAt && e.box) gone = true;
      return e;
    });
    jest.spyOn(s, "boxes").mockImplementation(() => (gone ? [] : real()));
    const t = deps(s);
    const code = await cmdGate(
      [
        "run",
        "--kind",
        "browser",
        "--box",
        "b1",
        "--label",
        "e2e",
        "--pw-version",
        "1.48.0",
        "--base-url",
        "http://den.localhost:4100",
        "--",
        "npm",
        "test",
      ],
      t.d,
    );
    expect(t.ran).toEqual([]);
    expect(code).not.toBe(0);
    expect(s.list().filter((e) => e.grantedAt)).toEqual([]);
  });
});
