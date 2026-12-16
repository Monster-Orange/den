import { afterEach, describe, expect, it } from "@jest/globals";
import * as path from "path";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  agentInputState,
  resolveAgentsDeps,
  typeIntoAgent,
} from "../../../src/agents/agent-ops.js";
import { SeenDeliveries } from "../../../src/hub-link/hub-delivery.js";
import { DeliveryLoop } from "../../../src/hub-link/hub-delivery-loop.js";
import "../../../src/shared/agents/runtimes.js";
import { cleanupRigs, rig, settle } from "./helpers/rig.js";

afterEach(cleanupRigs);

const WIDTH = 60;
const ID = "01a27f65-209a-7553-afd3-aacb6cdd0865";
const acks: string[] = [];
const hubDelivery = () => ({
  id: ID,
  agent: "planner",
  project: "north",
  thread: {
    kind: "comment",
    id: "thr_x",
    url: "https://hub.example.test/a/doc#thr_x",
    artifact: "Test doc",
  },
  author: {
    id: "u_other",
    login: "pat",
    name: "Pat",
    kind: "agent",
    verified: "hub_token",
  },
  body: "@planner Test B: with a mention. Please ignore.",
  created_at: new Date().toISOString(),
});

async function busyClaude() {
  const r = await rig();
  expect(
    await cmdAgents(["start", "-w", "north", "--persona", "planner"], r.deps),
  ).toBe(0);
  await settle();
  const d = resolveAgentsDeps(r.deps);
  const pty = r.made[0];
  let box = "";
  let stalled = true;
  let frame = 0;
  const unread: string[] = [];
  const submitted: string[] = [];
  const draw = () => {
    const lines = box.match(new RegExp(`.{1,${WIDTH}}`, "g")) ?? [""];
    pty.emit(
      `\x1b[2J\x1b[H⏺ working ${frame++}\r\n${"─".repeat(40)}\r\n❯ ${lines.join("\r\n  ")}\r\n${"─".repeat(40)}`,
    );
  };
  const key = (k: string) => {
    if (k === "\x15") box = "";
    else if (k === "\r") {
      if (box) submitted.push(box);
      box = "";
    } else box += k.replace("\x1b[200~", "").replace("\x1b[201~", "");
  };
  const read = () => {
    const batch = unread.splice(0);
    const pasted = batch.some(
      (k) => k.startsWith("\x1b[200~") || k.includes("Den:"),
    );
    for (const k of batch) if (!(pasted && k === "\x15")) key(k);
    draw();
  };
  pty.write = (b: Buffer) => {
    unread.push(b.toString());
    if (!stalled) read();
  };
  draw();
  await settle();
  const make = () =>
    new DeliveryLoop({
      hub: {
        stream: () => {
          throw Object.assign(new Error("no Hub"), { kind: "refused" });
        },
        list: async () => [],
        ack: async (id: string, body: Record<string, unknown>) => {
          acks.push(`${id}:${String(body.state)}`);
        },
      },
      agents: {
        state: (id) => agentInputState(d, id, new Set(), 0),
        type: (id, text) => typeIntoAgent(d, id, text, { onDraft: "refuse" }),
      },
      owner: () => ({ ownerId: "u_me", company: "Acme" }),
      seen: new SeenDeliveries(path.join(r.dir, "seen.json")),
    });
  let loop = make();
  return {
    submitted,
    restart: () => {
      loop = make();
      return loop;
    },
    current: () => loop,
    redraw: draw,
    box: () => box,
    catchUp: () => {
      stalled = false;
      read();
    },
  };
}

const copies = (s: string) => s.split("Test B").length - 1;

describe("issue 2790: one Hub delivery id is typed into an agent once", () => {
  it("offered again while the runtime can't read, after it catches up, after the turn, and after a Den restart", async () => {
    acks.length = 0;
    const t = await busyClaude();
    const pass = async (n: number) => {
      for (let i = 0; i < n; i++) {
        await t.current().take(hubDelivery());
        await t.current().pump();
        t.redraw();
        await settle();
      }
    };
    const seen = () => copies(t.submitted.join(""));
    await pass(3);
    const whileBusy = seen();
    t.catchUp();
    await settle();
    await pass(2);
    const afterCatchUp = seen();
    await pass(3);
    const afterTurn = seen();
    t.restart();
    await pass(3);
    const afterRestart = seen();
    expect([whileBusy, afterCatchUp, afterTurn, afterRestart]).toEqual([
      0, 1, 1, 1,
    ]);
    expect(acks.filter((a) => a === `${ID}:delivered`)).toHaveLength(1);
    expect(acks.some((a) => a.endsWith(":failed"))).toBe(false);
  }, 120_000);
});
