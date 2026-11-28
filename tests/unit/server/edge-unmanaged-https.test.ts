import { describe, expect, it } from "@jest/globals";
import type * as http from "http";
import { unmanagedEdgeHttps } from "../../../src/ui/server/request-guard.js";

function req(host: string, xfp?: string): http.IncomingMessage {
  return {
    headers: { host, ...(xfp ? { "x-forwarded-proto": xfp } : {}) },
    socket: { remoteAddress: "127.0.0.1" },
  } as unknown as http.IncomingMessage;
}
const edge = { hosts: ["second-den.acme.localhost"], fromEdge: () => true };

describe("edge.managed: false: a request the machine's edge forwarded over https", () => {
  it("is https on this Den's own host name, with the edge's X-Forwarded-Proto", () => {
    expect(
      unmanagedEdgeHttps(req("second-den.acme.localhost", "https"), edge),
    ).toBe(true);
    expect(
      unmanagedEdgeHttps(req("second-den.acme.localhost:443", "https"), edge),
    ).toBe(true);
  });

  it("is not https: plain http, another host name, a peer that isn't the edge, or no unmanaged edge", () => {
    expect(
      unmanagedEdgeHttps(req("second-den.acme.localhost", "http"), edge),
    ).toBe(false);
    expect(unmanagedEdgeHttps(req("second-den.acme.localhost"), edge)).toBe(
      false,
    );
    expect(unmanagedEdgeHttps(req("other.acme.localhost", "https"), edge)).toBe(
      false,
    );
    expect(
      unmanagedEdgeHttps(req("second-den.acme.localhost", "https"), {
        ...edge,
        fromEdge: () => false,
      }),
    ).toBe(false);
    expect(
      unmanagedEdgeHttps(req("second-den.acme.localhost", "https"), null),
    ).toBe(false);
  });
});
