import { describe, expect, it } from "@jest/globals";
import type * as http from "http";
import {
  checkRequest,
  isEdgePeer,
  type GuardContext,
} from "../../../src/ui/server/request-guard.js";

const PORT = 41239;
const AGENT = "Bearer den_at_agent";

const ctx = (): GuardContext => ({
  port: PORT,
  loopbackNames: ["localhost", "127.0.0.1", "[::1]"],
  edgeHosts: () => [],
  verifyBearer: (t) =>
    t === "den_at_agent"
      ? {
          kind: "agent",
          actor: "agent:a1",
          workspace: "north",
          grants: [],
          session: { name: "s1", id: "s1" },
        }
      : null,
  session: () => null,
  peerIsLoopback: (r) => r.socket?.remoteAddress === "127.0.0.1",
  peerIsEdge: (r) => isEdgePeer(r.socket?.remoteAddress),
  localNet: () => ({ own: ["127.0.0.1", "::1"], bridges: [] }),
});
const req = (method: string, url: string): http.IncomingMessage =>
  ({
    method,
    url,
    headers: { host: `localhost:${PORT}`, authorization: AGENT },
    socket: { remoteAddress: "127.0.0.1" },
  }) as unknown as http.IncomingMessage;

describe("an agent's token and signing in (SEC-2a)", () => {
  const refused = [
    ["GET", "/api/web/owner"],
    ["POST", "/api/web/owner/link"],
    ["GET", "/api/web/owner/link/abcdefghijklmnopqrstuvwxyz012345"],
    ["POST", "/api/web/owner/unlink"],
    ["GET", "/api/web/pair"],
    ["POST", "/api/web/pair"],
    ["GET", "/api/web/waiting"],
    ["POST", "/api/web/approve"],
    ["POST", "/api/web/deny"],
    ["POST", "/api/github/signin"],
    ["GET", "/api/github/signin/abcdefghijklmnopqrstuvwxyz012345"],
    ["POST", "/api/signin/code"],
    ["GET", "/api/signin/code/abcdefghijklmnopqrstuvwxyz012345"],
    ["GET", "/auth?c=x"],
  ] as const;

  it("reaches none of /api/web/*, /api/github/*, /api/signin/* or /auth", () => {
    for (const [m, p] of refused)
      expect([m, p, checkRequest(req(m, p), ctx())]).toMatchObject([
        m,
        p,
        { ok: false, status: 403, code: "agent_forbidden" },
      ]);
  });
});

describe("an agent's token and the admin password (R8)", () => {
  it("may read its status", () => {
    expect(
      checkRequest(req("GET", "/api/sudo-password/status"), ctx()),
    ).toMatchObject({ ok: true });
  });

  it("can't set, forget or load it", () => {
    for (const p of [
      "/api/sudo-password",
      "/api/sudo-password/forget",
      "/api/sudo-password/load-from-vault",
    ])
      expect([p, checkRequest(req("POST", p), ctx())]).toMatchObject([
        p,
        { ok: false, status: 403, code: "agent_forbidden" },
      ]);
  });
});
