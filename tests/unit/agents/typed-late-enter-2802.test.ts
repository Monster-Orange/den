import { afterEach, describe, expect, it } from "@jest/globals";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  resolveAgentsDeps,
  typeIntoAgent,
} from "../../../src/agents/agent-ops.js";
import { readRecord } from "../../../src/shared/agents/records.js";
import { typingDeps } from "../../../src/outbox/typing-deps.js";
import { sendFirstInstruction } from "../../../src/agents/input-cli.js";
import { unsent } from "../../../src/agents/typed-box-cli.js";
import { cleanupRigs, rig, settle } from "./helpers/rig.js";

afterEach(async () => {
  unsent.clear();
  await cleanupRigs();
});

const notice = (id: string) =>
  `Den: GitHub watch ${id} finished: acme/app pull request 7 (head abc1234): 3 passed, 0 failed.`;
const LATE_MS = 2600;

async function lateRedrawClaude() {
  const r = await rig();
  expect(
    await cmdAgents(["start", "-w", "north", "--persona", "planner"], r.deps),
  ).toBe(0);
  await settle();
  const d = resolveAgentsDeps(r.deps);
  const pty = r.made[0];
  let box = "";
  let shown = "";
  const submitted: string[] = [];
  const draw = () =>
    pty.emit(
      `\x1b[2J\x1b[H⏺ ready\r\n${"─".repeat(40)}\r\n❯ ${shown}\r\n${"─".repeat(40)}`,
    );
  pty.write = (b: Buffer) => {
    const k = b.toString();
    if (k === "\x15") box = shown = "";
    else if (k === "\r") {
      if (box) submitted.push(box);
      box = "";
      setTimeout(() => {
        shown = box;
        draw();
      }, LATE_MS);
    } else {
      box += k.replace("\x1b[200~", "").replace("\x1b[201~", "");
      shown = box;
    }
    draw();
  };
  draw();
  await settle();
  return {
    send: (text: string, deliveryId?: string) =>
      typeIntoAgent(d, "planner", text, deliveryId ? { deliveryId } : {}),
    viaDeps: (text: string, deliveryId: string) =>
      typingDeps(d).type("planner", text, undefined, deliveryId),
    say: async (text: string) => {
      const rec = readRecord(d.stateDir(), "planner")!;
      await sendFirstInstruction(d, rec.session.id, rec.runtime, text, {
        quietMs: 1500,
        maxMs: 10_000,
      });
    },
    submitted,
  };
}

describe("issue 2802: a notice that went in once is not typed again after another went out", () => {
  it("an Enter taken but redrawn late, a second notice, then the first one's retry (same delivery id): two submissions", async () => {
    const t = await lateRedrawClaude();
    const a = notice("gw-2802-a");
    const b = notice("gw-2802-b");
    await t.send(a, "dv-a");
    await settle(LATE_MS + 500);
    await t.send(b, "dv-b");
    await settle(LATE_MS + 500);
    await t.send(a, "dv-a");
    await settle(LATE_MS + 500);
    expect(t.submitted).toEqual([a, b]);
  }, 60000);

  it("two queued deliveries with different ids and the same text are both typed", async () => {
    const t = await lateRedrawClaude();
    const a = "yes";
    const b = notice("gw-2802-other");
    await t.send(a, "dv-1");
    await settle(LATE_MS + 500);
    await t.send(b, "dv-2");
    await settle(LATE_MS + 500);
    await t.send(a, "dv-3");
    await settle(LATE_MS + 500);
    expect(t.submitted).toEqual([a, b, a]);
  }, 60000);

  it("a person's own message with the same text, sent again after a late Enter, is typed again", async () => {
    const t = await lateRedrawClaude();
    const a = "yes";
    const b = notice("gw-2802-other");
    await t.send(a, "dv-1");
    await settle(LATE_MS + 500);
    await t.send(b, "dv-2");
    await settle(LATE_MS + 500);
    await t.say(a);
    await settle(LATE_MS + 500);
    expect(t.submitted).toEqual([a, b, a]);
  }, 60000);

  it("through typingDeps, a retry with the same delivery id is not typed again", async () => {
    const t = await lateRedrawClaude();
    const a = notice("gw-2802-deps-a");
    const b = notice("gw-2802-deps-b");
    await t.viaDeps(a, "m-a");
    await settle(LATE_MS + 500);
    await t.viaDeps(b, "m-b");
    await settle(LATE_MS + 500);
    await t.viaDeps(a, "m-a");
    await settle(LATE_MS + 500);
    expect(t.submitted).toEqual([a, b]);
  }, 60000);
});
