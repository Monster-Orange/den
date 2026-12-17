import { afterEach, describe, expect, it } from "@jest/globals";
import * as path from "path";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  agentInputState,
  resolveAgentsDeps,
  typeIntoAgent,
} from "../../../src/agents/agent-ops.js";
import {
  keepTyped,
  recallTyped,
  UNSENT_MS,
} from "../../../src/agents/typed-box-cli.js";
import { listRecords } from "../../../src/shared/agents/records.js";
import { sendFinish } from "../../../src/github/watch/send-finish.js";
import {
  embedDelivery,
  SeenDeliveries,
} from "../../../src/hub-link/hub-delivery.js";
import { DeliveryLoop } from "../../../src/hub-link/hub-delivery-loop.js";
import { getRuntime } from "../../../src/shared/agents/runtimes.js";
import { cleanupRigs, rig, settle } from "./helpers/rig.js";

afterEach(cleanupRigs);

const NOTICE = `Den: GitHub watch gw-2645 finished: acme/app pull request 7 (head abc1234): 3 passed, 0 failed. ${"All passed. ".repeat(4)}`;
const WIDTH = 60;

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
  const loop = new DeliveryLoop({
    hub: {
      stream: () => {
        throw Object.assign(new Error("no Hub"), { kind: "refused" });
      },
      list: async () => [],
      ack: async () => undefined,
    },
    agents: {
      state: (id) => agentInputState(d, id, new Set(), 0),
      type: (id, text) => typeIntoAgent(d, id, text, { onDraft: "refuse" }),
    },
    owner: () => null,
    seen: new SeenDeliveries(path.join(r.dir, "seen.json")),
  });
  const finished = (id: string) => ({
    id,
    agent: "planner",
    project: "north",
    phase: "done",
    doneAt: Date.now(),
    text: NOTICE.replace("gw-2645", id),
  });
  const told = (w: ReturnType<typeof finished>) =>
    sendFinish(
      w,
      (dv) => loop.takeLocal(dv),
      Date.now(),
      undefined,
      (id) => loop.landedLocal(id),
    );
  return {
    loop,
    finished,
    told,
    submitted,
    redraw: draw,
    runtime: () => getRuntime(listRecords(d.stateDir())[0].runtime)!,
    box: () => box,
    age: () => {
      const sid = listRecords(d.stateDir())[0].session.id;
      const left = recallTyped(d.stateDir(), sid);
      if (left)
        keepTyped(d.stateDir(), sid, {
          ...left,
          at: left.at - UNSENT_MS - 1,
        });
      return !!left;
    },
    catchUp: () => {
      stalled = false;
      read();
    },
  };
}

const copiesIn = (s: string, id: string) => s.split(id).length - 1;

async function passes(
  t: Awaited<ReturnType<typeof busyClaude>>,
  watches: ReturnType<typeof t.finished>[],
) {
  for (let i = 0; i < 4; i++) {
    for (const w of watches) await t.told(w);
    await t.loop.pump();
    t.redraw();
    await settle();
  }
}

describe("issue 2645: a finished watch's notice arrives once", () => {
  it("a runtime too busy to read its input for several passes gets one copy, sent once", async () => {
    const t = await busyClaude();
    const w = t.finished("gw-2645");
    await passes(t, [w]);
    t.catchUp();
    await settle();
    await passes(t, [w]);
    expect(t.submitted.map((x) => copiesIn(x, "gw-2645"))).toEqual([1]);
    expect(t.box()).toBe("");
    expect(w).toMatchObject({ delivered: true });
  }, 120_000);

  it("a second watch that finishes while the first is unsent: each arrives once", async () => {
    const t = await busyClaude();
    const first = t.finished("gw-2645");
    const second = t.finished("gw-2702");
    await passes(t, [first]);
    await passes(t, [first, second]);
    t.catchUp();
    await settle();
    await passes(t, [first, second]);
    await passes(t, [first, second]);
    const all = t.submitted.join("");
    expect([copiesIn(all, "gw-2645"), copiesIn(all, "gw-2702")]).toEqual([
      1, 1,
    ]);
    expect(t.box()).toBe("");
  }, 120_000);

  it("issue 2645: text left unsent in the box for longer than the wait is not typed over again", async () => {
    const t = await busyClaude();
    const w = t.finished("gw-2645");
    const rt = t.runtime();
    const was = rt.turnBusy;
    await passes(t, [w]);
    rt.turnBusy = () => true;
    for (let i = 0; i < 3; i++) {
      expect(t.age()).toBe(true);
      await passes(t, [w]);
    }
    rt.turnBusy = () => false;
    t.catchUp();
    await settle();
    await passes(t, [w]);
    rt.turnBusy = was;
    expect(t.submitted.map((x) => copiesIn(x, "gw-2645"))).toEqual([1]);
  }, 180_000);
  it("issue 2645: one Hub delivery id for a busy agent is typed once, however long it waits", async () => {
    const t = await busyClaude();
    const rt = t.runtime();
    const was = rt.turnBusy;
    const hubItem = embedDelivery({
      id: "hub-2645",
      agent: "planner",
      project: "north",
      origin: "Hub",
      text: "A Hub comment hub-2645 asks you to look at the plan.",
      at: Date.now(),
    });
    const offer = async () => {
      await t.loop.takeLocal(hubItem);
      await t.loop.pump();
      t.redraw();
      await settle();
    };
    await offer();
    rt.turnBusy = () => true;
    for (let i = 0; i < 3; i++) {
      expect(t.age()).toBe(true);
      await offer();
    }
    rt.turnBusy = () => false;
    t.catchUp();
    await settle();
    await offer();
    rt.turnBusy = was;
    expect(t.submitted.map((x) => copiesIn(x, "hub-2645"))).toEqual([1]);
  }, 180_000);
});
