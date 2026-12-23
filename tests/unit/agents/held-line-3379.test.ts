import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  agentInputState,
  resolveAgentsDeps,
  typeIntoAgent,
} from "../../../src/agents/agent-ops.js";
import { SeenDeliveries } from "../../../src/hub-link/hub-delivery.js";
import { DeliveryLoop } from "../../../src/hub-link/hub-delivery-loop.js";
import { holdLine } from "../../../src/hub-link/queued-line.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

afterEach(cleanupRigs);

const agents = (r: Rig, ...args: string[]) => cmdAgents(args, r.deps);
const line = (o: unknown) => `${JSON.stringify(o)}\n`;
const ask = () =>
  line({
    type: "user",
    timestamp: new Date().toISOString(),
    message: { role: "user", content: "plan the release" },
  });
const answer = () =>
  line({
    type: "assistant",
    timestamp: new Date().toISOString(),
    message: { role: "assistant", stop_reason: "end_turn", content: [] },
  });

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

describe("issue 3379: a kept note's id is the one the delivery loop knows", () => {
  it("reads as not arrived until it is taken, then as arrived", async () => {
    const r = await rig();
    const transcript = await started(r, "");
    fs.appendFileSync(transcript, ask());
    r.made[0].emit("> ");
    const loop = loopFor(r, new Set());
    const id = await holdLine(r.stateDir, "planner", "Den: note-3379", (dv) =>
      loop.takeLocal(dv),
    );
    await loop.pump();
    await settle();
    expect(loop.landedLocal(id!)).toBe(false);
    fs.appendFileSync(transcript, answer());
    await loop.pump();
    await settle();
    expect(Buffer.concat(r.made[0].writes).toString()).toContain("note-3379");
    expect(loop.landedLocal(id!)).toBe(true);
  }, 60_000);
});
