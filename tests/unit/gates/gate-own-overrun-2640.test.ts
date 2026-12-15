import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { GateStore } from "../../../src/gate/store.js";
import {
  GateOverrunRefused,
  askUnlessOverrun,
} from "../../../src/gate/own-overrun.js";

const tmps: string[] = [];
afterEach(() => {
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

const MIN = 60_000;

function rig() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-gate2640-"));
  tmps.push(dir);
  let now = Date.parse("2026-12-13T16:00:00Z");
  const store = new GateStore({
    platform: "linux",
    dir,
    now: () => now,
    alive: () => true,
    load: () => 0,
    groups: {
      record: (pid) =>
        ({ pgid: pid, start: "1", members: [{ pid, start: "1" }] }) as never,
      state: () => null,
      signal: () => {},
      boot: () => 1000,
    },
  });
  return {
    store,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

const ask = (store: GateStore, actor?: string, install = "/x/den-state") =>
  askUnlessOverrun(store, {
    kind: "cpu",
    who: "den · north",
    label: "sh",
    pid: 4242,
    estimateMin: 8,
    agent: !!actor,
    ...(actor ? { actor, install } : {}),
  });

const refusal = (f: () => unknown): GateOverrunRefused => {
  try {
    f();
  } catch (e) {
    if (e instanceof GateOverrunRefused) return e;
    throw e;
  }
  throw new Error("not refused");
};

describe("an agent's new ask behind its own overrun slot (issue 2640)", () => {
  it("is refused at once, naming the slot and its group; nothing queues", () => {
    const t = rig();
    const held = ask(t.store, "agent:coder");
    t.store.setRunPid(held.id, 7001, { group: 7001, cmd: "node" });
    t.advance(17 * MIN);
    const e = refusal(() => ask(t.store, "agent:coder"));
    expect(e.code).toBe("gate-overrun-held");
    expect(e.slot).toBe(held.id);
    expect(e.message).toContain(held.id);
    expect(e.message).toContain("-7001");
    expect(t.store.list()).toHaveLength(1);
  });

  it("a slot with no command is ended with gate_slot_release", () => {
    const t = rig();
    ask(t.store, "agent:coder");
    t.advance(17 * MIN);
    const e = refusal(() => ask(t.store, "agent:coder"));
    expect(e.message).toContain("gate_slot_release");
  });

  it("another install's same-named agent holding it doesn't refuse this one", () => {
    const t = rig();
    ask(t.store, "agent:coder", "/y/other-state");
    t.advance(17 * MIN);
    expect(() => ask(t.store, "agent:coder")).not.toThrow();
  });

  it("within the multiple, another agent, or a person: queued as before", () => {
    const t = rig();
    ask(t.store, "agent:coder");
    t.advance(15 * MIN);
    expect(() => ask(t.store, "agent:coder")).not.toThrow();
    t.advance(10 * MIN);
    expect(() => ask(t.store, "agent:other")).not.toThrow();
    expect(() => ask(t.store)).not.toThrow();
  });
});
