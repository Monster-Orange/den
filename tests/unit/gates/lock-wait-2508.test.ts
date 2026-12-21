import { afterEach, describe, expect, it } from "@jest/globals";
import { spawn, type ChildProcess } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  GateLockBusy,
  GateStore,
  checkGatePatch,
} from "../../../src/gate/store.js";
import {
  lockGiveUps,
  noteLockGiveUp,
  skipBusy,
} from "../../../src/gate/lock-wait.js";
import { cmdGate, type GateDeps } from "../../../src/gate/cli/gate-command.js";
import { gateView } from "../../../src/gate/view.js";
import { boxLines } from "../../../src/doctor/doctor-boxes.js";

const tmps: string[] = [];
const kids: ChildProcess[] = [];
afterEach(() => {
  for (const k of kids.splice(0)) k.kill("SIGKILL");
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

function newStore(settings: Record<string, number> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-lock2508-"));
  tmps.push(dir);
  const store = new GateStore({
    platform: "linux",
    dir,
    load: () => 0,
    cores: () => 18,
    free: () => 91,
    swap: () => 0,
    vms: () => null,
  });
  const c = checkGatePatch({ cpu_slots: 1, ...settings });
  if (!c.ok) throw new Error("bad settings");
  store.writeSettings(c.patch);
  return { dir, store };
}

function holdLock(dir: string, ms: number): void {
  const lock = path.join(dir, "lock");
  const k = spawn(
    process.execPath,
    [
      "-e",
      `const fs=require("fs");` +
        `setTimeout(()=>fs.rmSync(${JSON.stringify(lock)},{recursive:true,force:true}),${ms});` +
        `setInterval(()=>{},1000);`,
    ],
    { stdio: "ignore" },
  );
  kids.push(k);
  fs.mkdirSync(lock);
  fs.writeFileSync(path.join(lock, "pid"), String(k.pid));
}

function deps(store: GateStore, sleep: GateDeps["sleep"]) {
  const ran: string[] = [];
  const d: GateDeps = {
    store,
    env: {},
    out: () => {},
    err: () => {},
    now: Date.now,
    sleep,
    exec: (cmd) => {
      ran.push(cmd);
      return { pid: undefined, kill: () => {}, done: Promise.resolve(0) };
    },
    every: () => () => {},
    onSignal: () => () => {},
    exit: () => {},
    pid: process.pid,
    cwd: "/x/some-repo",
    descends: () => true,
  };
  return { d, ran };
}

const argv = ["run", "--kind", "cpu", "--", "make"];

describe("a busy gate lock doesn't drop a queued run (issue 2508)", () => {
  it("held 12 s by a live process: the run waits, then runs", async () => {
    const { dir, store } = newStore();
    const t = deps(store, () => Promise.resolve());
    holdLock(dir, 12_000);
    expect(await cmdGate(argv, t.d)).toBe(0);
    expect(t.ran).toEqual(["make"]);
    expect(gateView(store).lockGiveUps).toMatchObject({
      code: "gate_lock_busy",
    });
  }, 40_000);

  it("busy past the wait while the run is already queued: it keeps its place", async () => {
    const { dir, store } = newStore({ lock_wait_seconds: 1 });
    const first = store.ask({
      kind: "cpu",
      who: "den · a person",
      label: "first",
      pid: process.pid,
      estimateMin: 5,
    });
    let looks = 0;
    const t = deps(store, () => {
      looks += 1;
      if (looks === 1) {
        store.release(first.id);
        holdLock(dir, 2_500);
      }
      return Promise.resolve();
    });
    expect(await cmdGate(argv, t.d)).toBe(0);
    expect(t.ran).toEqual(["make"]);
  }, 30_000);

  it("a caller that isn't queued still gets the code after the wait", () => {
    const { dir, store } = newStore({ lock_wait_seconds: 1 });
    expect(gateView(store).lockGiveUps).toBeUndefined();
    holdLock(dir, 1_600);
    expect(() => store.list()).toThrow(GateLockBusy);
    expect(gateView(store).lockGiveUps).toMatchObject({
      code: "gate_lock_busy",
      count: 1,
    });
    expect(boxLines(store).lines.join()).toContain("gate_lock_busy");
  });

  it("counts only the waits of the last 24 hours", () => {
    const { dir } = newStore();
    const hour = 60 * 60_000;
    const now = Date.now();
    noteLockGiveUp(dir, now - 25 * hour);
    expect(lockGiveUps(dir, now)).toBeUndefined();
    noteLockGiveUp(dir, now - hour);
    expect(lockGiveUps(dir, now)).toMatchObject({
      count: 1,
      lastAt: new Date(now - hour).toISOString(),
    });
  });

  it("the wait is a setting: 1 to 600 seconds", () => {
    expect(newStore().store.settings().lockWaitSeconds).toBe(10);
    expect(checkGatePatch({ lock_wait_seconds: 0 }).ok).toBe(false);
    expect(checkGatePatch({ lock_wait_seconds: 601 }).ok).toBe(false);
    expect(checkGatePatch({ lock_wait_seconds: 30 }).ok).toBe(true);
  });
});

describe("a periodic read that meets a busy lock (issue 2566)", () => {
  it("while the job runs: the tick is skipped, the job's exit code comes back, the slot is released", async () => {
    const { dir, store } = newStore({ lock_wait_seconds: 1 });
    const t = deps(store, () => Promise.resolve());
    const ticks: (() => void)[] = [];
    let heldAfterTick: boolean[] = [];
    t.d.every = (_ms, fn) => {
      ticks.push(fn);
      return () => {};
    };
    t.d.exec = () => ({
      pid: undefined,
      kill: () => {},
      done: Promise.resolve().then(() => {
        holdLock(dir, 4_000);
        heldAfterTick = ticks.map((tick) => {
          tick();
          return fs.existsSync(path.join(dir, "lock"));
        });
        return 7;
      }),
    });
    expect(await cmdGate(argv, t.d)).toBe(7);
    expect(heldAfterTick.length).toBeGreaterThan(0);
    expect(heldAfterTick[0]).toBe(true);
    expect(gateView(store).slots).toEqual([]);
  }, 30_000);

  it("skips the tick, never throws, and reads again on the next one", () => {
    let calls = 0;
    const tick = skipBusy(() => {
      calls += 1;
      if (calls === 1) throw new GateLockBusy("/x/lock");
    });
    expect(() => tick()).not.toThrow();
    expect(() => tick()).not.toThrow();
    expect(calls).toBe(2);
  });

  it("lets any other error through", () => {
    const tick = skipBusy(() => {
      throw new TypeError("not a lock");
    });
    expect(() => tick()).toThrow(TypeError);
  });
});
