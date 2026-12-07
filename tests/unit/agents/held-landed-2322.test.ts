import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  agentInputState,
  resolveAgentsDeps,
  typeIntoAgent,
} from "../../../src/agents/agent-ops.js";
import {
  embedDelivery,
  SeenDeliveries,
} from "../../../src/hub-link/hub-delivery.js";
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

const MESSAGE = "relayed: please summarize the open tickets";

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

function loopFor(r: Rig, waiting: Set<string>, log?: (l: string) => void) {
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
    log,
    seen: new SeenDeliveries(path.join(r.dir, "seen.json")),
  });
}

const relayed = () =>
  embedDelivery({
    id: "m1",
    agent: "planner",
    project: "north",
    origin: "http://127.0.0.1:5173",
    text: MESSAGE,
    at: Date.now(),
  });

const typed = (r: Rig) => Buffer.concat(r.made[0].writes).toString();

describe("a relayed message: landed and logged (2322)", () => {
  it("idle agent: landed within one pump; mid-turn: not landed until the turn ends, then one log line with the wait", async () => {
    const r = await rig();
    const transcript = await started(r, "");
    fs.appendFileSync(
      transcript,
      line({
        type: "user",
        timestamp: new Date().toISOString(),
        message: { role: "user", content: "plan the release" },
      }),
    );
    r.made[0].emit("> ");
    const logs: string[] = [];
    const loop = loopFor(r, new Set(), (l) => logs.push(l));
    expect(await loop.takeLocal(relayed())).toBe(true);
    await loop.pump();
    await settle();
    expect(loop.landedLocal(relayed().id)).toBe(false);
    fs.appendFileSync(transcript, answer);
    await loop.pump();
    await settle();
    expect(typed(r)).toContain(MESSAGE);
    expect(loop.landedLocal(relayed().id)).toBe(true);
    expect(
      logs.filter((l) => l.includes(relayed().id) && l.includes("held")),
    ).toHaveLength(1);
  }, 60_000);

  it("idle agent: landed straight away, no held line", async () => {
    const r = await rig();
    await started(r, ask + answer);
    r.made[0].emit("> ");
    const logs: string[] = [];
    const loop = loopFor(r, new Set(), (l) => logs.push(l));
    await loop.takeLocal(relayed());
    await settle();
    expect(typed(r)).toContain(MESSAGE);
    expect(loop.landedLocal(relayed().id)).toBe(true);
    expect(logs.filter((l) => l.includes(relayed().id))).toHaveLength(0);
  }, 60_000);
});
