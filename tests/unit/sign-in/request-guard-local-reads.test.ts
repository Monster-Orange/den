import { describe, expect, it } from "@jest/globals";
import type * as http from "http";
import {
  checkRequest,
  type GuardContext,
} from "../../../src/sign-in/request-guard.js";

const PORT = 41236;
const HOST = `127.0.0.1:${PORT}`;

const ctx = (needProof: boolean): GuardContext => ({
  port: PORT,
  loopbackNames: ["localhost", "127.0.0.1", "[::1]"],
  edgeHosts: () => [],
  verifyBearer: (t) => (t === "den_person" ? "person:cli" : null),
  session: (r) =>
    r.headers.cookie
      ? ({ key: "s1", via: "code" } as ReturnType<
          NonNullable<GuardContext["session"]>
        >)
      : null,
  peerIsLoopback: () => true,
  localReadsNeedProof: () => needProof,
});

const get = (
  url: string,
  headers: Record<string, string> = {},
): http.IncomingMessage =>
  ({
    method: "GET",
    url,
    headers: { host: HOST, ...headers },
    socket: { remoteAddress: "127.0.0.1" },
  }) as unknown as http.IncomingMessage;

const READS = ["/", "/api/settings", "/api/agents", "/api/health"];

describe("a loopback read and the local-reads Setting", () => {
  for (const url of READS) {
    it(`${url}: off, no proof, passes`, () => {
      expect(checkRequest(get(url), ctx(false))).toMatchObject({ ok: true });
    });

    it(`${url}: on, no proof, refused`, () => {
      expect(checkRequest(get(url), ctx(true))).toMatchObject({
        ok: false,
        status: 401,
        code: "signin_required",
      });
    });

    it(`${url}: on, a token or a session passes`, () => {
      const token = { authorization: "Bearer den_person" };
      expect(checkRequest(get(url, token), ctx(true))).toMatchObject({
        ok: true,
      });
      const cookie = { cookie: "x=1" };
      expect(checkRequest(get(url, cookie), ctx(true))).toMatchObject({
        ok: true,
      });
    });
  }

  it("on: the sign-in routes and the server probe stay open", () => {
    for (const url of ["/signin", "/api/den-identity", "/api/server-info"])
      expect([url, checkRequest(get(url), ctx(true))]).toEqual([
        url,
        expect.objectContaining({ ok: true }),
      ]);
  });
});
