import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as http from "http";
import type { AddressInfo } from "net";
import * as net from "net";
import { createDenApi } from "../../../src/ui/mcp/api.js";
import { callTool, READ_TOOL_NAMES } from "../../../src/mcp/tools.js";
import type { ServerIdentity } from "../../../src/edge/server-identity.js";

const OWN = { root: "/srv/acme", product: "acme" };
const OTHER_ROOT = "/srv/acme-other";
const cfg = {
  actions: [],
  runTestsEnvs: ["local"],
  logsRemote: false,
  approvals: true,
};
const headers = () => ({ "x-den-actor": "agent" });

function stub(info: object) {
  const served: string[] = [];
  const server = http.createServer((req, res) => {
    const p = new URL(req.url ?? "/", "http://localhost").pathname;
    res.writeHead(200, { "Content-Type": "application/json" });
    if (p === "/api/server-info")
      return res.end(JSON.stringify({ pid: process.pid, ...info }));
    served.push(p);
    res.end(JSON.stringify([{ repo: "shop", service: "api", ok: true }]));
  });
  return { server, served };
}

let foreign: ReturnType<typeof stub>;
let ours: ReturnType<typeof stub>;
let foreignBase = "";
let oursBase = "";

async function listen(s: http.Server): Promise<string> {
  await new Promise<void>((r) => s.listen(0, "localhost", r));
  return `http://localhost:${(s.address() as AddressInfo).port}`;
}

beforeAll(async () => {
  foreign = stub({ version: "0.2.6", root: OTHER_ROOT, product: "acme-ops" });
  foreignBase = await listen(foreign.server);
  ours = stub({ version: "0.2.6", root: OWN.root, product: OWN.product });
  oursBase = await listen(ours.server);
});

afterAll(async () => {
  for (const s of [foreign.server, ours.server]) {
    s.closeAllConnections();
    await new Promise<void>((r) => s.close(() => r()));
  }
});

describe("MCP tools against the server on the port", () => {
  it("a foreign server: every read tool refuses, naming it, and serves no data", async () => {
    const api = createDenApi({
      baseUrl: foreignBase,
      cli: "acme",
      headers,
      identity: { own: OWN },
    });
    const port = new URL(foreignBase).port;
    for (const name of ["status", "services", "workspaces"]) {
      expect(READ_TOOL_NAMES).toContain(name);
      const r = await callTool(name, {}, { api, cfg, cli: "acme" });
      expect(r.isError).toBe(true);
      expect(r.text).toContain(
        `port ${port} is in use by acme-ops at ${OTHER_ROOT}; not this distribution's server`,
      );
      expect(r.text).not.toContain("shop");
    }
    expect(foreign.served).toEqual([]);
  });

  it("a failing server-info from a process in our folder: refused, and sent nothing", async () => {
    const seen: { path: string; actor?: string }[] = [];
    const failing = http.createServer((req, res) => {
      const p = new URL(req.url ?? "/", "http://localhost").pathname;
      seen.push({ path: p, actor: req.headers["x-den-actor"] as string });
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end('{"ok":false,"code":"internal"}');
    });
    const base = await listen(failing);
    try {
      const api = createDenApi({
        baseUrl: base,
        cli: "acme",
        headers,
        identity: { own: { root: process.cwd(), product: OWN.product } },
      });
      const r = await callTool(
        "status",
        {},
        {
          api,
          cfg: cfg as unknown as Parameters<typeof callTool>[2]["cfg"],
          cli: "acme",
        },
      );
      expect(r.isError).toBe(true);
      expect(seen.map((x) => x.path)).toEqual(["/api/server-info"]);
      expect(seen.filter((x) => x.actor !== undefined)).toEqual([]);
    } finally {
      failing.closeAllConnections();
      await new Promise<void>((r) => failing.close(() => r()));
    }
  });

  it("our server: served", async () => {
    const api = createDenApi({
      baseUrl: oursBase,
      cli: "acme",
      headers,
      identity: { own: OWN },
    });
    const r = await callTool("status", {}, { api, cfg, cli: "acme" });
    expect(r.isError).toBe(false);
    expect(r.text).toContain("shop");
    expect(ours.served).toContain("/api/health");
  });
});

describe("the identity check's cache", () => {
  function counted(answers: ServerIdentity[]) {
    let t = 0;
    const asked: number[] = [];
    const identify = async (port: number): Promise<ServerIdentity> => {
      asked.push(port);
      return answers[Math.min(asked.length - 1, answers.length - 1)];
    };
    return {
      asked,
      clock: { advance: (ms: number) => (t += ms) },
      check: { own: OWN, identify, now: () => t },
    };
  }

  it("trusts a positive answer for 30s, then checks again", async () => {
    const c = counted([{ kind: "ours" }]);
    const api = createDenApi({
      baseUrl: oursBase,
      cli: "acme",
      headers,
      identity: c.check,
    });
    await api.get("/api/health");
    await api.get("/api/services");
    c.clock.advance(29_000);
    await api.get("/api/health");
    expect(c.asked).toHaveLength(1);
    c.clock.advance(2_000);
    await api.get("/api/health");
    expect(c.asked).toHaveLength(2);
  });

  it("concurrent calls share one check", async () => {
    const c = counted([{ kind: "ours" }]);
    const api = createDenApi({
      baseUrl: oursBase,
      cli: "acme",
      headers,
      identity: c.check,
    });
    await Promise.all([
      api.get("/api/health"),
      api.get("/api/services"),
      api.get("/api/workspaces"),
    ]);
    expect(c.asked).toHaveLength(1);
  });

  it("re-checks after a connection error, and then sees the new server is foreign", async () => {
    const probe = net.createServer((sock) => sock.resetAndDestroy());
    await new Promise<void>((r) => probe.listen(0, "localhost", r));
    const port = (probe.address() as AddressInfo).port;
    const c = counted([
      { kind: "ours" },
      { kind: "foreign", who: `acme-ops at ${OTHER_ROOT}` },
    ]);
    const api = createDenApi({
      baseUrl: `http://localhost:${port}`,
      cli: "acme",
      headers,
      identity: c.check,
    });
    await expect(api.get("/api/health")).rejects.toThrow(/not running/);
    expect(c.asked).toHaveLength(1);
    await expect(api.get("/api/health")).rejects.toThrow(
      `port ${port} is in use by acme-ops at ${OTHER_ROOT}; not this distribution's server`,
    );
    expect(c.asked).toHaveLength(2);
    await new Promise<void>((r) => probe.close(() => r()));
  });

  it("a refused connection is 'not running', and the next call checks again", async () => {
    const real = globalThis.fetch;
    const c = counted([{ kind: "ours" }, { kind: "ours" }]);
    const api = createDenApi({
      baseUrl: oursBase,
      cli: "acme",
      headers,
      identity: c.check,
    });
    globalThis.fetch = (async () => {
      throw new TypeError("fetch failed", {
        cause: Object.assign(new Error("connect ECONNREFUSED"), {
          code: "ECONNREFUSED",
        }),
      });
    }) as typeof fetch;
    try {
      await expect(api.get("/api/health")).rejects.toThrow(/not running/);
    } finally {
      globalThis.fetch = real;
    }
    await api.get("/api/health");
    expect(c.asked).toHaveLength(2);
  });

  it("nothing listening is 'not running'; no answer in time is not served", async () => {
    for (const [id, msg] of [
      [{ kind: "none" }, /web server is not running/],
      [{ kind: "unresponsive" }, /no answer to \/api\/server-info\. /],
    ] as [ServerIdentity, RegExp][]) {
      const c = counted([id]);
      const api = createDenApi({
        baseUrl: oursBase,
        cli: "acme",
        headers,
        identity: c.check,
      });
      const before = ours.served.length;
      await expect(api.get("/api/health")).rejects.toThrow(msg);
      expect(ours.served.length).toBe(before);
    }
  });
});
