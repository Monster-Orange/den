import { afterEach, describe, expect, it, jest } from "@jest/globals";
import * as fs from "node:fs";
import { parse as parseYaml } from "yaml";
import * as os from "node:os";
import * as path from "node:path";
import {
  createOutbox,
  type OutboxState,
  type Route,
} from "../../../src/outbox/outbox.js";
import { outboxRoutes } from "../../../src/outbox/routes.js";
import { throughOutbox } from "../../../src/outbox/send.js";
import { readSwitch } from "../../../src/outbox/socket-switch.js";
import { sharedOutbox, startOutbox } from "../../../src/outbox/shared.js";
import type { AgentsResolved } from "../../../src/agents/deps-cli.js";

const D = {} as AgentsResolved;
const mem = () => {
  let d: OutboxState = {};
  return {
    load: () => structuredClone(d),
    save: (s: OutboxState) => void (d = structuredClone(s)),
  };
};
const idOf = (text: string) => /^\[den:([^\] ]+)/.exec(text)?.[1] as string;

describe("a send takes today's path while the switch is off (issue 2886)", () => {
  it("the raw typing runs with the same arguments and the outbox is never asked for", async () => {
    const raw = jest.fn(async () => true as boolean | "not-ready");
    const outbox = jest.fn(async () => {
      throw new Error("outbox must not be touched");
    });
    const send = throughOutbox(raw as never, () => false, outbox as never);
    const opts = { onDraft: "refuse" as const };
    expect(await send(D, "agent-1", "hello", opts)).toBe(true);
    expect(raw).toHaveBeenCalledWith(D, "agent-1", "hello", opts);
    expect(outbox).not.toHaveBeenCalled();
  });
  it("what the raw typing answers, the caller gets: false and not-ready too", async () => {
    for (const answer of [false, "not-ready"] as const) {
      const send = throughOutbox(
        (async () => answer) as never,
        () => false,
        (async () => {
          throw new Error("x");
        }) as never,
      );
      expect(await send(D, "a", "t")).toBe(answer);
    }
  });
});

describe("a config that cannot be read counts as the default, switch on (issue 2886)", () => {
  it("the message is typed through raw and the call answers as raw does", async () => {
    const raw = jest.fn(async () => true as boolean | "not-ready");
    const outbox = jest.fn(async () => {
      throw new Error("outbox must not be touched");
    });
    const send = throughOutbox(
      raw as never,
      () => {
        throw new Error("bad yaml");
      },
      outbox as never,
    );
    expect(await send(D, "agent-1", "hello")).toBe(true);
    expect(raw).toHaveBeenCalledWith(D, "agent-1", "hello", undefined);
    expect(outbox).not.toHaveBeenCalled();
  });
  it("readSwitch is on when the read throws, and follows the key when it does not", () => {
    expect(
      readSwitch(() => {
        throw new Error("bad yaml");
      }),
    ).toBe(true);
    expect(readSwitch(() => ({ outbox: { socket_route: false } }))).toBe(false);
    expect(readSwitch(() => ({}))).toBe(true);
    expect(readSwitch(() => parseYaml("outbox: [unclosed"))).toBe(true);
  });
});

describe("a send goes through the outbox and its socket route while the switch is on (issue 2886)", () => {
  const build = (socketOn: boolean) => {
    const socketSent: string[] = [];
    const typed: string[] = [];
    const raw = jest.fn(async () => true as boolean | "not-ready");
    const socket = {
      locate: () => ({ path: "/x.sock", key: "k" }),
      hasId: async () => false,
      running: async () => true,
    };
    const routes = outboxRoutes({
      socketOn: () => socketOn,
      socket,
      typing: {
        id: "typing",
        canConfirm: false,
        ready: async () => true,
        handOver: async (_a, _i, t) => (typed.push(t), { ok: true }),
        seen: async () => false,
      } as Route,
    });
    const socketRoute = routes[0];
    const spy: Route = {
      ...socketRoute,
      handOver: async (a, i, t, inc) => (
        socketSent.push(idOf(t)),
        (void a, void i, void inc, { ok: true } as const)
      ),
    };
    const outbox = createOutbox({ store: mem(), routes: [spy, routes[1]] });
    return {
      raw,
      socketSent,
      typed,
      send: throughOutbox(
        raw as never,
        () => true,
        (async () => outbox) as never,
      ),
      outbox,
    };
  };
  it("the message is handed to the socket route, the raw typing is not used, and the caller gets true", async () => {
    const { raw, socketSent, typed, send, outbox } = build(true);
    expect(await send(D, "agent-1", "hello")).toBe(true);
    expect(raw).not.toHaveBeenCalled();
    expect(socketSent).toHaveLength(1);
    expect(typed).toHaveLength(0);
    expect(outbox.status("agent-1")[0]).toMatchObject({
      state: "handed",
      route: "socket",
      sender: { kind: "den" },
    });
  });
  it("a message that cannot be placed at all gives the caller false", async () => {
    const outbox = createOutbox({
      store: mem(),
      routes: [
        {
          id: "typing",
          canConfirm: false,
          ready: async () => true,
          handOver: async () => ({ ok: false, reason: "agent-removed" }),
          seen: async () => false,
        },
      ],
    });
    const send = throughOutbox(
      (async () => true) as never,
      () => true,
      (async () => outbox) as never,
    );
    expect(await send(D, "agent-1", "hello")).toBe(false);
  });
});

describe("the server starts the one shared outbox (issue 2886)", () => {
  afterEach(() => {
    jest.useRealTimers();
  });
  it("startOutbox builds the shared instance for the state folder and one timer ticks it", () => {
    jest.useFakeTimers();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "outbox-start-"));
    const d = { stateDir: () => dir } as unknown as AgentsResolved;
    const before = jest.getTimerCount();
    startOutbox(() => d);
    expect(jest.getTimerCount()).toBe(before + 1);
    expect(sharedOutbox(d)).toBe(sharedOutbox(d));
    expect(jest.getTimerCount()).toBe(before + 1);
  });
  it("the agents' typing seam is the outbox's", async () => {
    const ops = await import("../../../src/agents/agent-ops.js");
    const send = await import("../../../src/outbox/send.js");
    expect(ops.typeIntoAgent).toBe(send.typeIntoAgent);
  });
});
