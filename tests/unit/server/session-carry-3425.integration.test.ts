import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type * as http from "http";
import { carrySession } from "../../../src/ui/server/web-restart.js";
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
    } as unknown as http.IncomingMessage;
    const res = {
      setHeader: (_name: string, value: string) => (set = value),
    } as unknown as http.ServerResponse;
    carrySession(
      req,
      res,
      (o.guard ?? person) as never,
      "port" in o ? o.port : 7002,
      7001,
      false,
    );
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
        } as unknown as http.IncomingMessage,
        {
          setHeader: (_n: string, v: string) => (set = v),
        } as unknown as http.ServerResponse,
        person as never,
        to,
        from,
        false,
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
