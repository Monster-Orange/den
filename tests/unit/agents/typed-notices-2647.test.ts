import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  resolveAgentsDeps,
  sendFirstInstruction,
  typeIntoAgent,
} from "../../../src/agents/agent-ops.js";
import {
  embedDelivery,
  SeenDeliveries,
} from "../../../src/hub-link/hub-delivery.js";
import { DeliveryLoop } from "../../../src/hub-link/hub-delivery-loop.js";
import "../../../src/shared/agents/runtimes.js";
import { cleanupRigs, rig, settle } from "./helpers/rig.js";

afterEach(cleanupRigs);

const NOTICE = "Den: the watch finished: 7 passed, 0 failed, id gw-2647";

async function terminal(
  o: {
    drawAfterMs?: number | null;
    swallow?: number;
    onBody?: () => void;
  } = {},
) {
  const r = await rig();
  expect(
    await cmdAgents(["start", "-w", "north", "--persona", "planner"], r.deps),
  ).toBe(0);
  await settle();
  const d = resolveAgentsDeps(r.deps);
  const pty = r.made[0];
  let box = "";
  let swallow = o.swallow ?? 0;
  const submitted: string[] = [];
  const most = { copies: 0 };
  const queue: string[] = [];
  let timer: NodeJS.Timeout | undefined;
  const draw = () =>
    pty.emit(`\x1b[2J\x1b[H⏺ working\r\n> ${box}\r\n${"─".repeat(40)}`);
  const apply = (key: string) => {
    if (key === "\x15") box = "";
    else if (key === "\r") {
      if (swallow > 0) swallow--;
      else if (box) {
        submitted.push(box);
        box = "";
      }
    } else box += key;
    most.copies = Math.max(most.copies, box.split("gw-2647").length - 1);
  };
  const flush = () => {
    for (const key of queue.splice(0)) apply(key);
    draw();
  };
  pty.write = (b: Buffer) => {
    const key = b.toString();
    if (key.includes("gw-2647")) o.onBody?.();
    queue.push(key);
    if (o.drawAfterMs === null) return;
    timer ??= setTimeout(() => {
      timer = undefined;
      flush();
    }, o.drawAfterMs ?? 0);
  };
  draw();
  await settle();
  const rec = JSON.parse(
    fs.readFileSync(path.join(r.stateDir, "agents", "planner.json"), "utf-8"),
  ) as { runtime: string; session: { id: string } };
  const send = () =>
    sendFirstInstruction(d, rec.session.id, rec.runtime, NOTICE, {
      quietMs: 0,
      maxMs: 0,
    });
  return {
    r,
    d,
    send,
    id: rec.session.id,
    runtime: rec.runtime,
    submitted,
    most,
    queue,
    flush,
    box: () => box,
    type: (text: string) => {
      box += text;
      draw();
    },
    empty: () => {
      box = "";
      draw();
    },
  };
}

describe("issue 2647: a notice is never left in the box", () => {
  it("a screen that shows the text late: looked at again, then sent", async () => {
    const t = await terminal({ drawAfterMs: 900 });
    expect(await t.send()).toBe(true);
    expect([t.submitted.length, t.box()]).toEqual([1, ""]);
  }, 60_000);

  it("the text never shows: Den takes it out again, and a later try sends one copy", async () => {
    const t = await terminal({ drawAfterMs: null });
    expect(await t.send()).toBe(false);
    t.flush();
    expect([t.box(), t.submitted.length]).toEqual(["", 0]);
    await settle();
    const done = t.send();
    const pump = setInterval(t.flush, 100);
    expect(await done).toBe(true);
    clearInterval(pump);
    expect([t.submitted.length, t.most.copies]).toEqual([1, 1]);
  }, 60_000);

  it("Enter is swallowed once: pressed again, and only then counted sent", async () => {
    const t = await terminal({ swallow: 1 });
    expect(await t.send()).toBe(true);
    expect([t.submitted.length, t.box()]).toEqual([1, ""]);
  }, 60_000);

  it("Enter never lands: not counted sent; the next try sends it without a second copy", async () => {
    const t = await terminal({ swallow: 2 });
    expect(await t.send()).toBe(false);
    expect(t.submitted).toHaveLength(0);
    expect(await t.send()).toBe(true);
    expect([t.submitted.length, t.most.copies]).toEqual([1, 1]);
  }, 60_000);

  it("the person deletes the unsent notice: it is sent again", async () => {
    const t = await terminal({ swallow: 2 });
    expect(await t.send()).toBe(false);
    t.empty();
    await settle();
    expect(await t.send()).toBe(true);
    expect(t.submitted).toHaveLength(1);
  }, 60_000);

  it("a dialog comes up over the typed notice: no Enter, and nothing erased", async () => {
    const t = await terminal({ drawAfterMs: null });
    const done = t.send();
    await new Promise((r) => setTimeout(r, 500));
    t.r.made[0].emit(
      "\x1b[2J\x1b[HDo you want to proceed?\r\n❯ 1. Yes\r\n  2. No\r\n",
    );
    expect(await done).toBe(false);
    expect(t.queue.filter((k) => k === "\r" || k === "\x15")).toEqual([]);
  }, 60_000);

  it("the person starts typing before Enter: Den presses none", async () => {
    const t = await terminal({ swallow: 1 });
    let presses = 0;
    const sent = await sendFirstInstruction(t.d, t.id, t.runtime, NOTICE, {
      quietMs: 0,
      maxMs: 0,
      held: () => presses++ > 0,
    });
    expect(sent).toBe(false);
    expect(t.submitted).toHaveLength(0);
  }, 60_000);

  it("a watcher pass while Den is still typing does not count it landed", async () => {
    const t = await terminal({ drawAfterMs: 900 });
    const seen: boolean[] = [];
    const loop = new DeliveryLoop({
      hub: {
        stream: () => {
          throw Object.assign(new Error("no Hub"), { kind: "refused" });
        },
        list: async () => [],
        ack: async () => undefined,
      },
      agents: {
        state: async () => "idle",
        type: (id, text) => {
          setTimeout(() => seen.push(loop.landedLocal(dv.id)), 300);
          return typeIntoAgent(t.d, id, text);
        },
      },
      owner: () => null,
      seen: new SeenDeliveries(path.join(t.r.dir, "seen.json")),
    });
    const dv = embedDelivery({
      id: "gw-2647",
      agent: "planner",
      project: "north",
      origin: "Den GitHub watch",
      text: NOTICE,
      at: Date.now(),
    });
    await loop.takeLocal(dv);
    await loop.pump();
    await settle();
    expect(seen).toEqual([false]);
    expect(loop.landedLocal(dv.id)).toBe(true);
  }, 60_000);
});
