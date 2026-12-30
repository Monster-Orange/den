import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  embedDelivery,
  SeenDeliveries,
} from "../../../src/hub-link/hub-delivery";
import {
  DeliveryLoop,
  type AgentState,
  type DeliveryHub,
} from "../../../src/hub-link/hub-delivery-loop";
import { throughOutbox } from "../../../src/outbox/send.js";
import type { Sender } from "../../../src/outbox/outbox.js";
import { typeFor } from "../../../src/hub-link/hub-delivery-service.js";
import type { AgentsResolved } from "../../../src/agents/deps-cli.js";

const D = {} as AgentsResolved;

describe("a caller says who sends (issue 2886, the senders)", () => {
  const queue = () => {
    const sends: { agent: string; text: string; sender: Sender }[] = [];
    return {
      sends,
      q: {
        send: (agent: string, text: string, sender: Sender) => (
          sends.push({ agent, text, sender }),
          "m1"
        ),
        tick: async () => undefined,
        status: () => [{ id: "m1", state: "sent-not-confirmed" }],
      },
    };
  };
  it.each<Sender>([
    { kind: "hub" },
    { kind: "agent", name: "den-builder" },
    { kind: "person" },
  ])("hands the outbox the sender %j that the caller gave", async (sender) => {
    const { sends, q } = queue();
    const send = throughOutbox(
      (async () => true) as never,
      () => true,
      (async () => q) as never,
    );
    await send(D, "agent-1", "hello", { sender });
    expect(sends).toEqual([{ agent: "agent-1", text: "hello", sender }]);
  });
  it("a caller that names no sender is Den", async () => {
    const { sends, q } = queue();
    const send = throughOutbox(
      (async () => true) as never,
      () => true,
      (async () => q) as never,
    );
    await send(D, "agent-1", "hello");
    expect(sends[0].sender).toEqual({ kind: "den" });
  });
  it("with the switch off, the raw typing still gets the caller's own options", async () => {
    const raw = jest.fn(async () => true as boolean | "not-ready");
    const send = throughOutbox(raw as never, () => false, (async () => {
      throw new Error("no");
    }) as never);
    await send(D, "agent-1", "hello", {
      onDraft: "refuse",
      sender: { kind: "hub" },
    });
    expect(raw).toHaveBeenCalledTimes(1);
  });
});

describe("the delivery loop names the sender it types for (issue 2886, the senders)", () => {
  let dir = "";
  beforeEach(
    () => void (dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-snd-"))),
  );
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const comment = (id: string) => ({
    id,
    agent: "ag-1",
    project: "web",
    thread: {
      kind: "comment",
      id: "th_1",
      url: "https://hub.example.test/a/doc-1#th_1",
      artifact: "Doc",
    },
    author: {
      id: "u_me",
      login: "pat",
      name: "Pat",
      kind: "person",
      verified: "hub_token",
    },
    body: "Make the heading shorter.",
    created_at: "2026-11-12T18:00:00Z",
  });
  const setup = () => {
    const typed: { text: string; sender: Sender | undefined }[] = [];
    const states: Record<string, AgentState> = { "ag-1": "idle" };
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
        state: async (a: string) => states[a] ?? "missing",
        type: async (_a: string, text: string, sender?: Sender) => (
          typed.push({ text, sender }),
          true
        ),
      },
      owner: () => ({ ownerId: "u_me", ownerLogin: "pat", company: "Acme" }),
      seen: new SeenDeliveries(path.join(dir, "seen.json")),
      answered: () => undefined,
    } as never);
    return { loop, typed };
  };
  const embed = (id: string, origin: string) =>
    embedDelivery({
      id,
      agent: "ag-1",
      project: "web",
      origin,
      text: "notice",
      at: 1,
    });

  it("a Hub comment is typed for the sender hub", async () => {
    const s = setup();
    await s.loop.take(comment("0193a0b0-0000-7000-8000-000000002886"));
    await s.loop.pump();
    expect(s.typed.map((t) => t.sender)).toEqual([{ kind: "hub" }]);
  });
  it.each(["Den GitHub watch", "Den gate slots"])(
    "a notice from %s is typed for the sender den",
    async (origin) => {
      const s = setup();
      await s.loop.takeLocal(embed("n1", origin));
      await s.loop.pump();
      expect(s.typed.map((t) => t.sender)).toEqual([{ kind: "den" }]);
    },
  );
});

describe("the delivery service hands the sender on to the typing (issue 2886, the senders)", () => {
  const stub = () => {
    const calls: { id: string; text: string; opts: unknown }[] = [];
    const ops = {
      typeIntoAgent: async (
        _d: unknown,
        id: string,
        text: string,
        opts?: unknown,
      ) => (calls.push({ id, text, opts }), true),
    };
    return { calls, type: typeFor(ops as never, D) };
  };
  it.each<Sender>([{ kind: "hub" }, { kind: "den" }])(
    "type(agent, text, %j) reaches typeIntoAgent with that sender",
    async (sender) => {
      const { calls, type } = stub();
      await type("agent-1", "hello", sender);
      expect(calls).toEqual([
        { id: "agent-1", text: "hello", opts: { onDraft: "refuse", sender } },
      ]);
    },
  );
  it("without a sender it passes none, so the outbox says den", async () => {
    const { calls, type } = stub();
    await type("agent-1", "hello");
    expect(calls[0].opts).toEqual({ onDraft: "refuse" });
  });
});
