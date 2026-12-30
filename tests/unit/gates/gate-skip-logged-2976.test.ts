import { afterEach, describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { GateStore } from "../../../src/gate/store.js";
import { GateNotices } from "../../../src/gate/gate-notices.js";
import { gateHolderDeps } from "../../../src/ui/server/gate-holder.js";
import { agentInputState } from "../../../src/agents/agent-ops.js";
import { busyReasonOf } from "../../../src/agents/busy-reason.js";

jest.mock("../../../src/agents/agent-ops.js", () => ({
  agentInputState: jest.fn(),
  agentDialogKind: jest.fn(),
}));
jest.mock("../../../src/agents/agent-routes.js", () => ({
  webDeps: () => ({}),
}));
jest.mock("../../../src/agents/busy-reason.js", () => ({
  busyReasonOf: jest.fn(),
}));

const tmps: string[] = [];
afterEach(() => {
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

const INSTALL = "/x/den-state";
const WORDS = "words-from-a-screen";

function rig() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-gatelog2976-"));
  tmps.push(dir);
  const box = { now: Date.now(), away: true, code: "draft" };
  const store = new GateStore({
    platform: "linux",
    dir,
    now: () => box.now,
    alive: () => true,
    load: () => 0,
  });
  store.writeSettings({ cpu_slots: 1 });
  const n = new GateNotices({
    store: () => store,
    install: INSTALL,
    projectOf: () => "north",
    relay: () => Promise.resolve(true),
    bell: () => {},
    now: () => box.now,
    atPrompt: () => Promise.resolve(!box.away),
    awayWhy: () => WORDS,
    awayCode: () => box.code,
    tell: () => Promise.resolve(true),
  });
  n.start();
  const pass = async (minutes: number) => {
    for (let i = 0; i < minutes * 2; i++) {
      box.now += 30_000;
      await n.tick();
    }
  };
  store.ask({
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
  const rows = () =>
    store
      .events()
      .filter((r) => r.id === mine.id && r.event.startsWith("skip"));
  const seen = () => rows().map((r) => [r.event, r.reason]);
  return { box, store, pass, mine, rows, seen };
}

describe("issue 2976: the slot log says when an ask is skipped", () => {
  it("adds one row with the reason code, however many passes", async () => {
    const t = rig();
    await t.pass(15);
    expect(t.seen()).toEqual([["skipped", "draft"]]);
    expect(JSON.stringify(t.rows())).not.toContain(WORDS);
    expect(t.rows()[0]).toMatchObject({
      actor: "agent:coder",
      install: INSTALL,
    });
  });

  it("adds a row when the reason changes", async () => {
    const t = rig();
    await t.pass(3);
    t.box.code = "dialog";
    await t.pass(3);
    expect(t.seen()).toEqual([
      ["skipped", "draft"],
      ["skipped", "dialog"],
    ]);
  });

  it("adds one row when the ask comes back", async () => {
    const t = rig();
    await t.pass(3);
    t.box.away = false;
    await t.pass(3);
    expect(t.seen()).toEqual([
      ["skipped", "draft"],
      ["skip-ended", undefined],
    ]);
  });

  it("adds nothing for an ask never skipped", async () => {
    const t = rig();
    t.box.away = false;
    await t.pass(3);
    expect(t.seen()).toEqual([]);
  });

  it("adds a new row when a mark that ran out is made again", async () => {
    const t = rig();
    await t.pass(3);
    t.box.now += 10 * 60_000;
    await t.pass(1);
    expect(t.seen()).toEqual([
      ["skipped", "draft"],
      ["skipped", "draft"],
    ]);
  });
});

describe("issue 2976: the gate's reason code", () => {
  it.each([
    ["busy", "turn", "turn"],
    ["busy", "draft", "draft"],
    ["stopped", "turn", "stopped"],
    ["missing", null, "missing"],
    ["busy", null, null],
  ])("state %s, busy reason %s is code %s", async (state, busy, code) => {
    (
      agentInputState as unknown as jest.Mock<() => Promise<string>>
    ).mockResolvedValueOnce(state);
    (
      busyReasonOf as unknown as jest.Mock<() => string | null>
    ).mockReturnValue(busy);
    const deps = gateHolderDeps(() => new Set());
    await deps.atPrompt("coder");
    expect(deps.awayCode("coder")).toBe(code);
  });
});
