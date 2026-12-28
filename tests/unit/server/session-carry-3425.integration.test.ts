import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as http from "http";
import type { AddressInfo } from "net";
import * as os from "os";
import * as path from "path";
import {
  createApprovalQueue,
  handleApprovalRoutes,
  type HeldActions,
} from "../../../src/approvals/approval-routes.js";
import {
  APPROVE_KEY_HEADER,
  approveKeyHash,
} from "../../../src/sign-in/web-session.js";
import {
  setPrincipal,
  type GuardResult,
} from "../../../src/sign-in/request-guard.js";
import { carrySession } from "../../../src/sign-in/carry-session.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { signedIn } from "./helpers/signed-in.js";

describe("the session follows Den to a new port (#3425)", () => {
  const person = {
    ok: true,
    principal: { kind: "person-browser", session: { key: "k" } },
    via: "loopback",
  };
  function carried(o: {
    guard?: unknown;
    host?: string;
    port?: unknown;
    cookie: string;
  }): string | undefined {
    let set: string | undefined;
    const req = {
      headers: { host: o.host ?? "localhost:7001", cookie: o.cookie },
      socket: { localPort: 7001 },
    } as unknown as http.IncomingMessage;
    const res = {
      setHeader: (_name: string, value: string) => (set = value),
    } as unknown as http.ServerResponse;
    carrySession(req, res, (o.guard ?? person) as never, {
      restarting: true,
      port: "port" in o ? o.port : 7002,
    });
    return set;
  }
  const cookie = "den_session_7001=abc";

  it("sets the person's own session under the new port's name", () => {
    expect(carried({ cookie })).toMatch(/^den_session_7002=abc; /);
    expect(carried({ cookie })).toContain("HttpOnly");
    expect(carried({ cookie, host: "127.0.0.1:7001" })).toBeDefined();
    expect(carried({ cookie, host: "[::1]:7001" })).toBeDefined();
  });

  it.each([
    [
      "an agent view",
      {
        guard: {
          ...person,
          principal: { ...person.principal, view: { agent: "a" } },
        },
      },
    ],
    ["a token", { guard: { ...person, principal: { kind: "person" } } }],
    ["an agent", { guard: { ...person, principal: { kind: "agent" } } }],
    ["a refused request", { guard: { ok: false } }],
    ["an address that isn't loopback", { host: "den.acme.localhost" }],
    ["the edge", { guard: { ...person, via: "edge" } }],
    ["a restart that keeps its port", { port: 7001 }],
    ["no new port", { port: undefined }],
    ["a port that isn't a number", { port: "7002" }],
  ])("sets nothing for %s", (_what, o) => {
    expect(carried({ cookie, ...o })).toBeUndefined();
  });

  describe("on a second server with the same state folder", () => {
    let first: AgentsPageServer;
    let second: Awaited<ReturnType<AgentsPageServer["webAlso"]>>;
    beforeAll(async () => {
      first = await startAgentsPageServer();
      second = await first.webAlso();
    }, 120_000);
    afterAll(async () => {
      await second?.close();
      await first?.stop();
    });

    it("accepts the carried cookie, and nothing without it", async () => {
      const s = await signedIn(first.stateDir, first.base);
      const from = Number(new URL(first.base).port);
      const to = Number(new URL(second.base).port);
      let set = "";
      carrySession(
        {
          headers: {
            host: `localhost:${from}`,
            cookie: `${s.name}=${s.value}`,
          },
          socket: { localPort: from },
        } as unknown as http.IncomingMessage,
        {
          setHeader: (_n: string, v: string) => (set = v),
        } as unknown as http.ServerResponse,
        person as never,
        { restarting: true, port: to },
      );
      const renewed = async (cookie: string) => {
        const r = await fetch(`${second.base}/`, {
          headers: { cookie, "sec-fetch-dest": "document" },
          redirect: "manual",
        });
        return r.headers.getSetCookie().join();
      };
      expect(await renewed("")).not.toContain(`den_session_${to}=`);
      const carriedOver = set.split(";")[0]!;
      expect(await renewed(carriedOver)).toContain(carriedOver);
    });
  });
});

describe("the bell's decide answer (#3425)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-carry-"));
  let result: Record<string, unknown> = {};
  const actions: HeldActions = {
    den_restart: {
      check: (a) => ({
        ok: true,
        args: { reason: String(a.reason) },
        summary: `restart Den (${String(a.reason)})`,
        params: {},
        details: [],
      }),
      run: async () => ({ ok: true, ...result }),
    },
  };
  const queue = createApprovalQueue(actions, () => dir);
  const person = { kind: "person-browser", session: "s1" } as const;
  let server: http.Server;
  let port = 0;
  const key = "k".repeat(43);

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      setPrincipal(req, person);
      const guard = {
        ok: true,
        principal: person,
        via: "loopback",
        beyond: false,
        session: { key: "s1", csrf: "c", approveKeyHash: approveKeyHash(key) },
      } as unknown as Extract<GuardResult, { ok: true }>;
      void handleApprovalRoutes(
        req,
        res,
        new URL(req.url!, "http://x").pathname,
        guard,
        { queue, actions, enabled: () => true, autoAllow: () => null },
      );
    });
    await new Promise<void>((r) => server.listen(0, "localhost", r));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(async () => {
    await new Promise((r) => server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  async function allow(answer: Record<string, unknown>) {
    result = answer;
    const base = `http://localhost:${port}`;
    const send = (url: string, body: unknown) =>
      fetch(`${base}${url}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: `den_session_${port}=abc`,
          [APPROVE_KEY_HEADER]: key,
        },
        body: JSON.stringify(body),
      });
    const asked = await send("/api/approvals", {
      action: "den_restart",
      args: { reason: JSON.stringify(answer) },
    });
    const { id } = (await asked.json()) as { id: string };
    const decided = await send(`/api/approvals/${id}/decide`, {
      decision: "allow",
    });
    expect(decided.status).toBe(200);
    return decided.headers.getSetCookie().join();
  }

  it("sets the cookie for the port the restart moves to", async () => {
    expect(await allow({ restarting: true, port: 7002 })).toMatch(
      /^den_session_7002=abc; /,
    );
  });

  it("sets nothing for an allowed action that isn't restarting", async () => {
    expect(await allow({ port: 7003 })).toBe("");
  });
});
