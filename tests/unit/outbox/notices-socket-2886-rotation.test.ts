import { afterAll, describe, expect, it, jest } from "@jest/globals";
import * as fs from "node:fs";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import type { AgentsResolved } from "../../../src/agents/deps-cli.js";
import { createOutbox, type OutboxState } from "../../../src/outbox/outbox.js";
import { outboxRoutes } from "../../../src/outbox/routes.js";
import { throughOutbox } from "../../../src/outbox/send.js";
import {
  readSwitch,
  socketRouteEnabled,
  socketRouteOn,
} from "../../../src/outbox/socket-switch.js";
import {
  typingRoute,
  type TypingDeps,
} from "../../../src/outbox/typing-route.js";

const D = {} as AgentsResolved;
const AGENT = "den-worker-1";
const NOTICE =
  "Den: this session is done, because it has compacted 3 times (session rotation).";
const tmps: string[] = [];
afterAll(() =>
  tmps.forEach((d) => fs.rmSync(d, { recursive: true, force: true })),
);

const mem = () => {
  let d: OutboxState = {};
  return {
    load: () => structuredClone(d),
    save: (s: OutboxState) => void (d = structuredClone(s)),
  };
};

const listen = (sock: string) =>
  new Promise<{ lines: string[]; close: () => void }>((resolve) => {
    const lines: string[] = [];
    const conns = new Set<net.Socket>();
    const srv = net.createServer((c) => {
      conns.add(c);
      let buf = "";
      c.on("data", (b) => {
        buf += b.toString();
        const parts = buf.split("\n");
        buf = parts.pop() ?? "";
        lines.push(...parts);
      });
      c.on("error", () => undefined);
    });
    srv.listen(sock, () =>
      resolve({
        lines,
        close: () => (conns.forEach((c) => c.destroy()), srv.close()),
      }),
    );
  });

const busyTyping = (typed: string[]): TypingDeps => ({
  state: async () => "busy",
  hasDraft: () => false,
  type: async (_a, text) => (typed.push(text), true),
});

describe("Den's own notices go over the session socket (issue 2886)", () => {
  it("the socket route is on when nothing is set, and off only when the person turned it off", () => {
    expect(socketRouteOn(null)).toBe(true);
    expect(socketRouteOn({})).toBe(true);
    expect(socketRouteOn({ outbox: { socket_route: false } })).toBe(false);
    expect(readSwitch(() => ({}))).toBe(true);
  });

  it("a config with no outbox block uses the socket route", () => {
    expect(socketRouteEnabled(() => ({ agents: {} }))).toBe(
      process.env.DEN_OUTBOX_SOCKET_ROUTE === "off" ? false : true,
    );
    expect(readSwitch(() => ({ agents: {} }))).toBe(true);
    expect(readSwitch(() => ({ outbox: {} }))).toBe(true);
  });

  it("DEN_OUTBOX_SOCKET_ROUTE=off turns the route off whatever the config says; unset it follows the config", () => {
    const was = process.env.DEN_OUTBOX_SOCKET_ROUTE;
    try {
      process.env.DEN_OUTBOX_SOCKET_ROUTE = "off";
      expect(socketRouteEnabled(() => ({}))).toBe(false);
      delete process.env.DEN_OUTBOX_SOCKET_ROUTE;
      expect(socketRouteEnabled(() => ({}))).toBe(true);
      expect(
        socketRouteEnabled(() => ({ outbox: { socket_route: false } })),
      ).toBe(false);
    } finally {
      if (was === undefined) delete process.env.DEN_OUTBOX_SOCKET_ROUTE;
      else process.env.DEN_OUTBOX_SOCKET_ROUTE = was;
    }
  });

  it("a rotation notice to a busy agent that has a socket goes over the socket and is never typed", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "n2886-"));
    tmps.push(dir);
    const sock = path.join(dir, "a.sock");
    const srv = await listen(sock);
    const typed: string[] = [];
    const raw = jest.fn(async () => true as boolean | "not-ready");
    const routes = outboxRoutes({
      socketOn: () => readSwitch(() => ({})),
      socket: {
        locate: () => ({ path: sock, key: "k".repeat(64) }),
        hasId: async () => false,
        running: async () => true,
        settleMs: 20,
      },
      typing: typingRoute(busyTyping(typed)),
    });
    const outbox = createOutbox({ store: mem(), routes });
    const send = throughOutbox(
      raw as never,
      () => readSwitch(() => ({})),
      (async () => outbox) as never,
    );
    await send(D, AGENT, NOTICE);
    await new Promise((r) => setTimeout(r, 80));
    srv.close();
    expect(raw).not.toHaveBeenCalled();
    expect(typed).toEqual([]);
    expect(srv.lines.map((l) => JSON.parse(l).type)).toEqual(["auth", "user"]);
    expect(JSON.parse(srv.lines[1]!).message.content).toContain(NOTICE);
  });

  it("with no socket, a notice is never typed into a busy agent: it waits", async () => {
    const typed: string[] = [];
    const routes = outboxRoutes({
      socketOn: () => true,
      socket: {
        locate: () => null,
        hasId: async () => false,
        running: async () => true,
      },
      typing: typingRoute(busyTyping(typed)),
    });
    const outbox = createOutbox({ store: mem(), routes });
    const send = throughOutbox(
      (async () => true) as never,
      () => true,
      (async () => outbox) as never,
    );
    await send(D, AGENT, NOTICE);
    await outbox.tick(AGENT);
    expect(typed).toEqual([]);
    expect(outbox.status(AGENT)[0]).toMatchObject({ state: "waiting" });
  });

  it("the typing route itself refuses to hand over to a busy agent", async () => {
    const typed: string[] = [];
    const res = await typingRoute(busyTyping(typed)).handOver(
      AGENT,
      "m1",
      NOTICE,
    );
    expect(typed).toEqual([]);
    expect(res).toMatchObject({ ok: false, later: true });
  });
});
