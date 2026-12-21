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

const GRANT =
  "Den: your browser slot is granted: browser-1. Call gate_slot_request with this id to start; it passes to the next in line after 3 min.";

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

const typed = (r: Rig) => Buffer.concat(r.made[0].writes).toString();

const grant = (id: string) =>
  embedDelivery({
    id,
    agent: "planner",
    project: "north",
    origin: "Den gate slots",
    text: `${GRANT} (${id})`,
    at: Date.now(),
  });

describe("issue 2976: a slot grant for an agent that ended its turn to wait", () => {
  it("is typed at once while the claim window is open", async () => {
    const r = await rig();
    await started(r, ask + answer);
    r.made[0].emit("> ");
    const loop = loopFor(r, new Set());
    expect(await loop.takeLocal(grant("gate-a-granted-1"))).toBe(true);
    await loop.pump();
    await settle();
    expect(typed(r)).toContain("gate-a-granted-1");
  }, 60_000);
});
