import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { jest } from "@jest/globals";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  agentInputState,
  busyReasonOf,
  resolveAgentsDeps,
  typeIntoAgent,
} from "../../../src/agents/agent-ops.js";
import {
  embedDelivery,
  SeenDeliveries,
} from "../../../src/hub-link/hub-delivery.js";
import { promptFallback } from "../../../src/agents/input-cli.js";
import { DeliveryLoop } from "../../../src/hub-link/hub-delivery-loop.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

afterEach(cleanupRigs);

const agents = (r: Rig, ...args: string[]) => cmdAgents(args, r.deps);
const line = (o: unknown) => `${JSON.stringify(o)}\n`;
const ask = line({
  type: "user",
  timestamp: new Date().toISOString(),
  message: { role: "user", content: "plan the release" },
});
const answer = line({
  type: "assistant",
  timestamp: new Date().toISOString(),
  message: { role: "assistant", stop_reason: "end_turn", content: [] },
});

const NOTICE =
  "Den: your cpu slot is granted: cpu-9f. Call gate_slot_request with this id to start; it passes to the next in line after 3 min.";

async function started(r: Rig, transcript: string): Promise<string> {
  expect(await agents(r, "start", "-w", "north", "--persona", "planner")).toBe(
    0,
  );
  await settle();
  const rec = JSON.parse(
    fs.readFileSync(path.join(r.stateDir, "agents", "planner.json"), "utf-8"),
  ) as { resumeToken: string };
  const claude = path.join(r.dir, "claude-config");
  const dir = path.join(claude, "projects", "-work");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${rec.resumeToken}.jsonl`);
  fs.writeFileSync(file, transcript);
  r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: claude };
  return file;
}

function loopFor(r: Rig, waiting: Set<string>) {
  const d = resolveAgentsDeps(r.deps);
  return new DeliveryLoop({
    hub: {
      stream: () => {
        throw Object.assign(new Error("no Hub"), { kind: "refused" });
      },
      list: async () => [],
      ack: async () => {
        throw new Error("a relayed message is never acked");
      },
    },
    agents: {
      state: (id) => agentInputState(d, id, waiting),
      type: (id, text) => typeIntoAgent(d, id, text),
    },
    owner: () => null,
    seen: new SeenDeliveries(path.join(r.dir, "seen.json")),
  });
}

const grant = () =>
  embedDelivery({
    id: "gate-cpu-9f-granted-1",
    agent: "planner",
    project: "north",
    origin: "Den gate slots",
    text: NOTICE,
    at: Date.now(),
  });

const PLAIN = "\x1b[2J\x1b[Hsome words the runtime drew\r\nmore words\r\n";
const DIALOG =
  "\x1b[2J\x1b[HDo you want to proceed?\r\n❯ 1. Yes\r\n  2. No\r\n";
const MIN = 60_000;

let skew = 0;
const real = Date.now.bind(Date);
beforeEach(() => {
  skew = 0;
  jest.spyOn(Date, "now").mockImplementation(() => real() + skew);
});
afterEach(() => {
  jest.restoreAllMocks();
});

async function idleAgent(screen: string, transcript = ask + answer) {
  const r = await rig();
  const file = await started(r, transcript);
  r.made[0].emit(screen);
  const d = resolveAgentsDeps(r.deps);
  const state = (waiting: Set<string> = new Set()) =>
    agentInputState(d, "planner", waiting);
  const wait = async (min: number) => {
    for (let t = 0; t < min * MIN; t += 50_000) {
      skew += Math.min(50_000, min * MIN - t);
      const at = new Date(real() + skew);
      if (fs.existsSync(file)) fs.utimesSync(file, at, at);
      if (transcript === ask)
        fs.writeFileSync(
          file,
          line({
            type: "user",
            timestamp: at.toISOString(),
            message: { role: "user", content: "plan the release" },
          }),
        );
      await state();
    }
  };
  return { r, d, state, wait, file };
}

const typed = (r: Rig) => Buffer.concat(r.made[0].writes).toString();

describe("issue 2976: an agent whose turn is over but whose prompt Den can't see", () => {
  it("is held at first, and ready once the prompt has been missing for 2 minutes", async () => {
    const t = await idleAgent(PLAIN);
    expect(await t.state()).toBe("busy");
    expect(busyReasonOf("planner")).toBe("not_at_prompt");
    expect(promptFallback("planner")).toBe(false);
    await t.wait(1);
    expect(await t.state()).toBe("busy");
    await t.wait(2);
    expect(await t.state()).toBe("idle");
    expect(promptFallback("planner")).toBe(true);
  }, 60_000);

  it("the notice is typed after that, not before", async () => {
    const t = await idleAgent(PLAIN);
    const loop = loopFor(t.r, new Set());
    await loop.takeLocal(grant());
    await loop.pump();
    await settle();
    expect(typed(t.r)).not.toContain("cpu-9f");
    await t.wait(3);
    await loop.pump();
    await settle();
    expect(typed(t.r)).toContain("cpu-9f");
  }, 60_000);

  it("a dialog on screen still holds it, however long", async () => {
    const t = await idleAgent(DIALOG);
    await t.wait(10);
    expect(await t.state()).toBe("busy");
    expect(busyReasonOf("planner")).toBe("dialog");
    expect(promptFallback("planner")).toBe(false);
  }, 60_000);

  it("a turn that is not over still holds it", async () => {
    const t = await idleAgent(PLAIN, ask);
    await t.wait(3);
    expect(await t.state()).toBe("busy");
    expect(busyReasonOf("planner")).toBe("turn");
    expect(promptFallback("planner")).toBe(false);
  }, 60_000);

  it("an agent waiting on its person is held with that reason", async () => {
    const t = await idleAgent("> ");
    expect(await t.state(new Set(["planner"]))).toBe("busy");
    expect(busyReasonOf("planner")).toBe("waiting");
  }, 60_000);

  it("a prompt that shows again clears the fallback", async () => {
    const t = await idleAgent(PLAIN);
    await t.wait(3);
    expect(await t.state()).toBe("idle");
    expect(promptFallback("planner")).toBe(true);
    t.r.made[0].emit("\x1b[2J\x1b[H> ");
    expect(await t.state()).toBe("idle");
    expect(promptFallback("planner")).toBe(false);
    expect(busyReasonOf("planner")).toBeNull();
  }, 60_000);
  it("no transcript to say whether the turn is over: never falls back", async () => {
    const t = await idleAgent(PLAIN);
    fs.rmSync(t.file);
    await t.wait(5);
    expect(await t.state()).toBe("busy");
    expect(promptFallback("planner")).toBe(false);
  }, 60_000);

  it("a dialog that appears after the fallback fired: nothing is typed", async () => {
    const t = await idleAgent(PLAIN);
    await t.wait(3);
    expect(await t.state()).toBe("idle");
    expect(promptFallback("planner")).toBe(true);
    t.r.made[0].emit(DIALOG);
    await settle();
    expect(await typeIntoAgent(t.d, "planner", NOTICE)).toBe(false);
    expect(typed(t.r)).not.toContain("cpu-9f");
  }, 60_000);
});
