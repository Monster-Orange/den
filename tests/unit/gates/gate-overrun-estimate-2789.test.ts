import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { gateOverrunWaiting } from "../../../src/gate/gate-overrun-bell.js";
import { GateNotices } from "../../../src/gate/gate-notices.js";
import type { Delivery } from "../../../src/hub-link/hub-delivery.js";
import { GateStore } from "../../../src/gate/store.js";

const tmps: string[] = [];
afterEach(() => {
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

const T0 = Date.parse("2026-12-16T06:00:00Z");
const MIN = 60_000;
const WHO = "den · north · agent:coder";

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-gate2789-"));
  tmps.push(dir);
  let now = T0;
  const store = new GateStore({
    platform: "linux",
    dir,
    now: () => now,
    alive: () => true,
  });
  return {
    store,
    advance: (ms: number) => {
      now += ms;
    },
    at: () => now,
  };
}

const ask = (t: ReturnType<typeof setup>, estimateMin?: number) =>
  t.store.ask({
    kind: "browser",
    who: WHO,
    label: "full check",
    pid: 1,
    agent: true,
    actor: "agent:coder",
    ...(estimateMin !== undefined ? { estimateMin } : {}),
  });

function pastRuns(t: ReturnType<typeof setup>, minutes: number[]) {
  for (const m of minutes) {
    const e = ask(t, 10);
    t.advance(m * MIN);
    t.store.release(e.id);
  }
}

const waiting = (t: ReturnType<typeof setup>) =>
  gateOverrunWaiting(t.store.list(), t.store.settings(), t.at());

describe("issue 2789: an overdue notice names the estimate the run was asked with", () => {
  it("a 20 min estimate over a 2 min usual run: the item names the usual time 2 and what was asked, 20, and the run is overdue by the usual time", () => {
    const t = setup();
    pastRuns(t, [2, 2, 2]);
    const e = ask(t, 20);
    expect(e).toMatchObject({
      estimateMin: 20,
      expectedMin: 2,
      padded: true,
    });
    t.advance(5 * MIN);
    expect(waiting(t)).toEqual([
      expect.objectContaining({
        id: e.id,
        estimateMin: 2,
        askedMin: 20,
        overMin: 3,
      }),
    ]);
  });

  it("an estimate that isn't padded names only its own estimate", () => {
    const t = setup();
    pastRuns(t, [10, 10, 10]);
    const e = ask(t, 12);
    expect(e.padded).toBeUndefined();
    t.advance(25 * MIN);
    const [w] = waiting(t);
    expect(w).toMatchObject({ id: e.id, estimateMin: 12 });
    expect(w).not.toHaveProperty("askedMin");
  });
});

describe("issue 2789: the notices to the agent and to its lead", () => {
  function notices(t: ReturnType<typeof setup>) {
    const relayed: Delivery[] = [];
    const n = new GateNotices({
      store: () => t.store,
      install: "den",
      projectOf: (a) => (a === "coder" || a === "lead" ? "north" : null),
      leadOf: (_p, a) => Promise.resolve(a === "coder" ? "lead" : null),
      relay: (dv) => {
        relayed.push(dv);
        return Promise.resolve(true);
      },
      bell: () => {},
      now: t.at,
    });
    n.start();
    return { n, relayed };
  }

  it("a padded run: both figures in the agent's line and in the lead's", async () => {
    const t = setup();
    pastRuns(t, [2, 2, 2]);
    const e = ask(t, 20);
    const { n, relayed } = notices(t);
    t.advance(5 * MIN);
    await n.tick();
    const own = relayed.find((d) => d.agent === "coder")!;
    const lead = relayed.find((d) => d.agent === "lead")!;
    for (const d of [own, lead]) {
      expect(d.text).toContain(e.id);
      expect(d.text).toContain("20 min");
      expect(d.text).toContain("2 min");
    }
  });

  it("a run that isn't padded: only its own estimate", async () => {
    const t = setup();
    pastRuns(t, [10, 10, 10]);
    ask(t, 12);
    const { n, relayed } = notices(t);
    t.advance(25 * MIN);
    await n.tick();
    const own = relayed.find((d) => d.agent === "coder")!;
    expect(own.text).toContain("12 min");
    expect(own.text).not.toMatch(/\b(?:2|20) min/);
  });
});
