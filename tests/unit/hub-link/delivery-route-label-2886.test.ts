import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AgentsResolved } from "../../../src/agents/deps-cli.js";
import { SeenDeliveries } from "../../../src/hub-link/hub-delivery";
import {
  DeliveryLoop,
  type DeliveryHub,
} from "../../../src/hub-link/hub-delivery-loop";
import {
  appendJournal,
  journalPage,
  type JournalEntry,
} from "../../../src/hub-link/hub-delivery-journal";
import { createOutbox, type OutboxState } from "../../../src/outbox/outbox.js";
import { outboxRoutes } from "../../../src/outbox/routes.js";
import { lastRoute, throughOutbox } from "../../../src/outbox/send.js";
import { typingRoute } from "../../../src/outbox/typing-route.js";

let dir = "";
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "route-label-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const raw = (id: string) => ({
  id,
  agent: "ag-1",
  project: "web",
  thread: {
    kind: "comment",
    id: `th_${id}`,
    url: "https://hub.example.test/a/doc",
    artifact: "Doc",
  },
  author: {
    id: "u_me",
    login: "pat",
    name: "Pat",
    kind: "person",
    verified: "hub_session",
  },
  body: "Make it shorter.",
  created_at: "2026-11-12T18:00:00Z",
});

function loopWith(route: ((a: string) => string | undefined) | undefined) {
  const events: JournalEntry[] = [];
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
      state: async () => "idle",
      why: async () => null,
      type: async () => true,
      ...(route ? { route } : {}),
    },
    owner: () => ({ ownerId: "u_me", company: "Acme" }),
    seen: new SeenDeliveries(path.join(dir, "seen.json")),
    journal: (e: JournalEntry) => events.push(e),
  } as ConstructorParameters<typeof DeliveryLoop>[0]);
  return { loop, events };
}

describe("the delivery journal says which route carried a delivery (issue 2886)", () => {
  it.each(["socket", "typing"])(
    "a typed event carries route %s",
    async (route) => {
      const { loop, events } = loopWith(() => route);
      await loop.take(raw("d1"));
      await loop.pump();
      expect(events.find((e) => e.outcome === "typed")).toMatchObject({
        route,
      });
    },
  );

  it("a typed event has no route when the agents seam can't tell", async () => {
    const { loop, events } = loopWith(undefined);
    await loop.take(raw("d1"));
    await loop.pump();
    const typed = events.find((e) => e.outcome === "typed")!;
    expect(typed).toBeDefined();
    expect(typed).not.toHaveProperty("route");
  });

  it("delivery_journal's page keeps the route of a typed event, and only a plain code", async () => {
    const f = path.join(dir, "journal.jsonl");
    const base = { at: "2026-11-12T18:00:00.000Z", agent: "ag-1" };
    appendJournal(f, {
      ...base,
      id: "d1",
      outcome: "typed",
      route: "socket",
    } as JournalEntry);
    appendJournal(f, {
      ...base,
      id: "d2",
      outcome: "typed",
      route: "Bad-Code",
    } as JournalEntry);
    const page = await journalPage(f, { agent: "ag-1" });
    const routes = page.events.map((e) => (e as { route?: string }).route);
    expect(routes).toContain("socket");
    expect(routes).not.toContain("Bad-Code");
  });
});

describe("the outbox says which route took a message (issue 2886)", () => {
  const mem = () => {
    let d: OutboxState = {};
    return {
      load: () => structuredClone(d),
      save: (s: OutboxState) => void (d = structuredClone(s)),
    };
  };
  const build = (socketOn: boolean) => {
    const routes = outboxRoutes({
      socketOn: () => socketOn,
      socket: {
        locate: () => ({ path: "/x.sock", key: "k" }),
        hasId: async () => false,
        running: async () => true,
      },
      typing: {
        id: "typing",
        canConfirm: false,
        ready: async () => true,
        handOver: async () => ({ ok: true }),
        seen: async () => false,
      },
    });
    const spy = {
      ...routes[0]!,
      handOver: async () => ({ ok: true }) as const,
    };
    return createOutbox({ store: mem(), routes: [spy, routes[1]!] });
  };

  it("lastRoute is socket when the socket route took it", async () => {
    const outbox = build(true);
    const send = throughOutbox(
      (async () => true) as never,
      () => true,
      (async () => outbox) as never,
    );
    await send({} as AgentsResolved, "agent-1", "hello");
    expect(lastRoute("agent-1")).toBe("socket");
  });

  it("lastRoute is typing when the switch is off and the raw typing ran", async () => {
    const send = throughOutbox(
      (async () => true) as never,
      () => false,
      (async () => build(false)) as never,
    );
    await send({} as AgentsResolved, "agent-2", "hello");
    expect(lastRoute("agent-2")).toBe("typing");
  });

  it("lastRoute is typing when the typing route took it", async () => {
    const outbox = build(false);
    const send = throughOutbox(
      (async () => true) as never,
      () => true,
      (async () => outbox) as never,
    );
    await send({} as AgentsResolved, "agent-3", "hello");
    expect(lastRoute("agent-3")).toBe("typing");
  });

  it("a message still waiting has no route, never the route of the agent's earlier message", async () => {
    const first = build(true);
    const sendFirst = throughOutbox(
      (async () => true) as never,
      () => true,
      (async () => first) as never,
    );
    await sendFirst({} as AgentsResolved, "agent-4", "hello");
    expect(lastRoute("agent-4")).toBe("socket");
    const waiting = createOutbox({
      store: mem(),
      routes: outboxRoutes({
        socketOn: () => false,
        socket: {
          locate: () => null,
          hasId: async () => false,
          running: async () => true,
        },
        typing: typingRoute({
          state: async () => "busy",
          hasDraft: () => false,
          type: async () => true,
        }),
      }),
    });
    const sendSecond = throughOutbox(
      (async () => true) as never,
      () => true,
      (async () => waiting) as never,
    );
    await sendSecond({} as AgentsResolved, "agent-4", "again");
    expect(waiting.status("agent-4")[0]).toMatchObject({ state: "waiting" });
    expect(lastRoute("agent-4")).toBeUndefined();
  });
});
