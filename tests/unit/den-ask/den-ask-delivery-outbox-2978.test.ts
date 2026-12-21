import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { createOutbox, type OutboxState } from "../../../src/outbox/outbox.js";
import { throughOutbox } from "../../../src/outbox/send.js";
import {
  ASK_NO_ANSWER_MS,
  sendAsk,
} from "../../../src/shared/den-ask/store.js";
import { DenAskWatch } from "../../../src/shared/den-ask/watch.js";

function outbox() {
  let state: OutboxState = {};
  let now = 1_000;
  let ready = false;
  const handed: string[] = [];
  const box = createOutbox({
    store: {
      load: () => structuredClone(state),
      save: (s) => void (state = structuredClone(s)),
    },
    now: () => now,
    routes: [
      {
        id: "typing",
        canConfirm: false,
        ready: async () => ready,
        handOver: async (_a, _id, text) => {
          handed.push(text);
          return { ok: true };
        },
        seen: async () => false,
      },
    ],
  });
  return {
    box,
    handed,
    list: () => state["lead-1"] ?? [],
    free: () => (ready = true),
    at: (t: number) => (now = t),
  };
}

const den = { kind: "den" } as const;

describe("issue 2978: the outbox under an ask", () => {
  it("sent twice with one key, a message is queued and handed once", async () => {
    const o = outbox();
    o.free();
    o.box.send("lead-1", "ask", den, { id: "k1" });
    await o.box.tick("lead-1");
    expect(o.box.send("lead-1", "ask", den, { id: "k1" })).toBe("k1");
    await o.box.tick("lead-1");
    expect(o.handed).toHaveLength(1);
  });

  it("a failed message with that key is queued again", async () => {
    const o = outbox();
    o.box.send("lead-1", "ask", den, { id: "k1", expiresAt: 1_500 });
    o.at(1_500);
    await o.box.tick("lead-1");
    o.box.send("lead-1", "ask", den, { id: "k1" });
    o.free();
    await o.box.tick("lead-1");
    expect(o.handed).toHaveLength(1);
    expect(o.list()).toHaveLength(1);
  });

  it("a message still waiting at its deadline is never handed", async () => {
    const o = outbox();
    o.box.send("lead-1", "ask", den, { id: "k1", expiresAt: 5_000 });
    await o.box.tick("lead-1");
    o.at(5_000);
    o.free();
    await o.box.tick("lead-1");
    expect(o.handed).toEqual([]);
    expect(o.list()[0]).toMatchObject({ state: "failed", reason: "expired" });
  });

  it("the typing path carries the key and the deadline to the outbox", async () => {
    const sent: unknown[] = [];
    const type = throughOutbox(
      async () => true,
      () => true,
      async () => ({
        send: (_a, _t, _s, o) => {
          sent.push(o);
          return o?.id ?? "x";
        },
        tick: async () => undefined,
        status: () => [],
      }),
    );
    await type({} as never, "lead-1", "t", { onceId: "k1", expiresAt: 9 });
    expect(sent).toEqual([{ id: "k1", expiresAt: 9 }]);
  });
});

describe("issue 2978: the watch names each delivery and its deadline", () => {
  let d: string;
  beforeEach(() => {
    d = fs.mkdtempSync(path.join(os.tmpdir(), "den-ask-key-"));
  });
  afterEach(() => {
    fs.rmSync(d, { recursive: true, force: true });
  });

  it("an ask retried after a failure keeps one key, with the ask's deadline", async () => {
    sendAsk(d, {
      id: "a1",
      from: { den: "mine", agent: "w1", project: "den" },
      to: { den: "release", project: "checker", lead: "lead-1" },
      text: "t",
      why: "w",
      at: 1_000,
    });
    const seen: unknown[] = [];
    const w = new DenAskWatch({
      dir: d,
      den: "release",
      now: () => 2_000,
      facts: () => [{ project: "checker", lead: "lead-1", running: true }],
      accepts: () => true,
      docsLink: "https://den.example.test/docs/den-ask.md",
      type: async (_agent, _text, o) => {
        seen.push(o);
        if (seen.length === 1) throw new Error("boom");
        return true;
      },
      log: () => undefined,
    });
    await w.tick();
    await w.tick();
    const want = {
      onceId: "den-ask-a1",
      expiresAt: 1_000 + ASK_NO_ANSWER_MS,
    };
    expect(seen).toEqual([want, want]);
  });
});
