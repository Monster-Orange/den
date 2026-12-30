import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  embedDelivery,
  SeenDeliveries,
} from "../../../src/hub-link/hub-delivery";
import {
  DeliveryLoop,
  type DeliveryHub,
} from "../../../src/hub-link/hub-delivery-loop";
import { recordTurnEnded } from "../../../src/outbox/record-reader";

let dir = "";
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-quick-turn-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const START = Date.parse("2026-12-29T12:00:00Z");
type Route = "typed" | "socket";
type Rec = Record<string, unknown>;
const stamp = (at: number) => new Date(at).toISOString();

const said = (route: Route, text: string, at: number): Rec => ({
  type: "user",
  timestamp: stamp(at),
  message: {
    role: "user",
    content:
      route === "typed"
        ? text
        : `Another Claude session sent a message:\n[den:m1] ${text}\n\nThis came from another Claude session`,
  },
});
const answer = (at: number, stop = "end_turn"): Rec => ({
  type: "assistant",
  timestamp: stamp(at),
  message: {
    role: "assistant",
    stop_reason: stop,
    content: stop === "tool_use" ? [{ type: "tool_use", name: "Bash" }] : [],
  },
});
const queued = (text: string, at: number): Rec => ({
  type: "queue-operation",
  operation: "enqueue",
  content: text,
  timestamp: stamp(at),
});
const absorbed = (text: string, at: number): Rec => ({
  type: "attachment",
  timestamp: stamp(at),
  attachment: { type: "queued_command", prompt: text },
});
const lines = (recs: Rec[]) =>
  recs.map((r) => `${JSON.stringify(r)}\n`).join("");

function setup() {
  const st = {
    state: "idle" as "idle" | "busy",
    clock: START,
    file: path.join(dir, "old.jsonl") as string | null,
    onType: (_text: string, _at: number): void => undefined,
  };
  const typed: string[] = [];
  const hub: DeliveryHub = {
    stream: () => {
      throw Object.assign(new Error("no stream"), { kind: "refused" });
    },
    list: async () => [],
    ack: async () => undefined,
  };
  const loop = new DeliveryLoop({
    hub,
    agents: {
      state: async () => st.state,
      type: async (_a, text) => {
        typed.push(text);
        st.onType(text, st.clock);
        return true;
      },
      turnEnded: async (_a, texts, since) =>
        st.file !== null && recordTurnEnded(st.file, texts, since),
    },
    now: () => st.clock,
    owner: () => null,
    seen: new SeenDeliveries(path.join(dir, "seen.json")),
  });
  const send = (n: number) =>
    loop.takeLocal(
      embedDelivery({
        id: `watch-${n}`,
        agent: "ag-1",
        project: "web",
        origin: "Den GitHub watch",
        text: `notice number ${n} is ready`,
        at: st.clock,
      }),
    );
  const step = async (ms = 1000) => {
    st.clock += ms;
    await loop.pump();
  };
  const write = (recs: Rec[], file = st.file!) =>
    fs.appendFileSync(file, lines(recs));
  return { loop, st, typed, send, step, write };
}

async function secondGoes(t: ReturnType<typeof setup>): Promise<boolean> {
  await t.send(2);
  await t.step();
  await t.step();
  return t.typed.length === 2;
}

async function first(t: ReturnType<typeof setup>): Promise<string> {
  await t.send(1);
  await t.step();
  expect(t.typed).toHaveLength(1);
  return t.typed[0];
}

describe.each<Route>(["typed", "socket"])(
  "issue 3458: a turn quicker than Den's look (%s)",
  (route) => {
    const turn = (text: string, at: number) => [
      said(route, text, at + 10),
      answer(at + 20),
    ];

    it("counts as finished, and the next message goes", async () => {
      const t = setup();
      t.st.onType = (text, at) => t.write(turn(text, at));
      await first(t);
      expect(await secondGoes(t)).toBe(true);
    });

    it("stays open: the finished turn is older than the message", async () => {
      const t = setup();
      t.write(turn("notice number 1 is ready", START - 60_000));
      await first(t);
      expect(await secondGoes(t)).toBe(false);
    });

    it("stays open: an older turn ends after the message was typed", async () => {
      const t = setup();
      t.write([said(route, "plan the release", START - 60_000)]);
      t.st.onType = (_text, at) => t.write([answer(at + 20)]);
      await first(t);
      expect(await secondGoes(t)).toBe(false);
    });

    it("stays open: the message is only queued", async () => {
      const t = setup();
      t.st.onType = (text, at) =>
        t.write([queued(text, at + 10), answer(at + 20)]);
      await first(t);
      expect(await secondGoes(t)).toBe(false);
    });

    it("stays open while its turn runs, and while a dialog is on", async () => {
      const t = setup();
      t.st.onType = (text, at) =>
        t.write([said(route, text, at + 10), answer(at + 20, "tool_use")]);
      await first(t);
      expect(await secondGoes(t)).toBe(false);
      t.write([answer(t.st.clock)]);
      t.st.state = "busy";
      await t.step();
      expect(t.typed).toHaveLength(1);
    });

    it("keeps the old wait for a message read during another turn", async () => {
      const t = setup();
      t.write([said(route, "plan the release", START - 60_000)]);
      t.st.onType = (text, at) =>
        t.write([absorbed(text, at + 10), answer(at + 20)]);
      await first(t);
      expect(await secondGoes(t)).toBe(false);
      await t.step(2 * 60_000);
      expect(t.typed).toHaveLength(2);
    });

    it("stays open: only part of a batch is in the finished turn", async () => {
      const t = setup();
      t.st.onType = (_text, at) =>
        t.write(turn("notice number 1 is ready", at));
      t.st.state = "busy";
      await t.send(1);
      await t.send(3);
      t.st.state = "idle";
      await t.step();
      expect(t.typed).toHaveLength(1);
      expect(await secondGoes(t)).toBe(false);
    });

    it.each(["missing", "unreadable", "cut", "none"])(
      "keeps the two minute fallback when the record is %s",
      async (kind) => {
        const t = setup();
        t.st.onType = (text, at) => {
          if (kind === "cut")
            fs.appendFileSync(
              t.st.file!,
              lines(turn(text, at)) + '{"type":"us',
            );
        };
        if (kind === "unreadable") fs.mkdirSync(t.st.file!);
        if (kind === "none") t.st.file = null;
        await first(t);
        expect(await secondGoes(t)).toBe(false);
        await t.step(2 * 60_000);
        expect(t.typed).toHaveLength(2);
      },
    );

    it("does not read an old file once the conversation moved on", async () => {
      const t = setup();
      t.write(turn("notice number 1 is ready", START - 60_000));
      t.st.onType = () => {
        t.st.file = path.join(dir, "new.jsonl");
        t.write([answer(t.st.clock)]);
      };
      await first(t);
      expect(await secondGoes(t)).toBe(false);
    });
  },
);
