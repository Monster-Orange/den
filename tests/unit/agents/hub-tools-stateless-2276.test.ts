import { afterEach, describe, expect, it, jest } from "@jest/globals";
import * as http from "http";
import type { AddressInfo } from "net";
import {
  HUB_PROOF_MS,
  hubMcpHooks,
  noteHubMcpInit,
  readHubMcpInit,
} from "../../../src/shared/agents/hub-mcp-connect.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { hubToolsMissing } from "../../../src/ui/cli/mcp-reconnect.js";
import { resolveAgentsDeps } from "../../../src/agents/agent-ops.js";
import { handleHubProxy } from "../../../src/hub-link/hub-proxy-routes.js";
import { setPrincipal } from "../../../src/sign-in/request-guard.js";
import {
  verifyActorToken,
  actorTokenOf,
} from "../../../src/sign-in/actor-token.js";
import { cleanupRigs, rig, settle } from "./helpers/rig.js";

const HUB = "https://hub.example.test";
const servers: http.Server[] = [];
afterEach(async () => {
  jest.restoreAllMocks();
  for (const s of servers.splice(0)) {
    s.closeAllConnections();
    await new Promise<void>((r) => s.close(() => r()));
  }
  await cleanupRigs();
});

async function listen(s: http.Server): Promise<string> {
  servers.push(s);
  await new Promise<void>((x) => s.listen(0, "127.0.0.1", x));
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
}

async function sessionless() {
  const r = await rig({
    hub: async () => ({ url: HUB, token: "hubi_TESTONLY_stateless" }),
  });
  expect(
    await cmdAgents(["start", "-w", "north", "--persona", "planner"], r.deps),
  ).toBe(0);
  await settle();
  const fault = new Set<string>();
  const holds = () => ({ reached: () => {}, held: Promise.resolve() });
  const slow = { hub: holds(), upstream: holds() };
  const toHub = { requests: 0 };
  const hub = http.createServer((req, res) => {
    toHub.requests += 1;
    let body = "";
    req.on("data", (c) => (body += String(c)));
    req.on("end", async () => {
      if (!body.endsWith("}")) {
        res.writeHead(400);
        res.end();
        return;
      }
      const { id, method } = JSON.parse(body) as {
        id?: number;
        method: string;
      };
      slow.hub.reached();
      await slow.hub.held;
      if (fault.has("down") || fault.has(method)) {
        res.writeHead(502);
        res.end();
        return;
      }
      if (id === undefined) {
        res.writeHead(202);
        res.end();
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id, result: {} }));
    });
  });
  const hubUrl = await listen(hub);
  const den = http.createServer((req, res) => {
    const t = verifyActorToken(
      r.stateDir,
      String(req.headers.authorization ?? "").slice(7),
    );
    if (t)
      setPrincipal(req, {
        kind: "agent",
        actor: t.actor,
        workspace: t.workspace,
        grants: t.grants,
        session: t.session,
      });
    void handleHubProxy(
      req,
      res,
      new URL(req.url ?? "/", "http://x").pathname,
      {
        upstream: async () => {
          slow.upstream.reached();
          await slow.upstream.held;
          return { base: hubUrl, mcpUrl: `${hubUrl}/mcp`, headers: {} };
        },
        ...hubMcpHooks(r.stateDir),
      },
    );
  });
  const base = await listen(den);
  const token = actorTokenOf(r.made[0].opts.env) ?? "";
  const post = async (body: string, signal?: AbortSignal) => {
    const res = await fetch(`${base}/hub/mcp`, {
      method: "POST",
      ...(signal ? { signal } : {}),
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body,
    });
    await res.text();
    return res.status;
  };
  const send = (method: string, id?: number, signal?: AbortSignal) =>
    post(JSON.stringify({ jsonrpc: "2.0", id, method }), signal);
  const initialize = async () => {
    await send("initialize", 1);
    await send("notifications/initialized");
  };
  const connect = async () => {
    await initialize();
    await send("tools/list", 2);
  };
  const missingLater = async (ms = 60_000) => {
    const later = Date.now() + ms;
    jest.spyOn(Date, "now").mockReturnValue(later);
    const d = resolveAgentsDeps(r.deps);
    const got = await hubToolsMissing(d);
    jest.restoreAllMocks();
    return got.map((m) => m.id);
  };
  const giveUpOnInitialize = async (at: "hub" | "upstream") => {
    let release = () => {};
    slow[at].held = new Promise<void>((x) => (release = x));
    const holding = new Promise<void>((x) => (slow[at].reached = x));
    const gone = new AbortController();
    const asked = send("initialize", 1, gone.signal).catch(() => 0);
    await holding;
    gone.abort();
    await asked;
    await new Promise((x) => setTimeout(x, 100));
    release();
    await new Promise((x) => setTimeout(x, 200));
  };
  const leaveDuringBody = async () => {
    const read = new Promise<void>((x) => (slow.upstream.reached = x));
    const req = http.request(`${base}/hub/mcp`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        "content-length": "200",
      },
    });
    req.on("error", () => {});
    await new Promise<void>((x) =>
      req.write('{"jsonrpc":"2.0","id":1,"method":"initialize"', () => x()),
    );
    await new Promise((x) => setTimeout(x, 100));
    req.destroy();
    await read;
    await new Promise((x) => setTimeout(x, 200));
  };
  return {
    r,
    fault,
    toHub,
    leaveDuringBody,
    post,
    send,
    initialize,
    connect,
    missingLater,
    giveUpOnInitialize,
  };
}

describe("a Hub without sessions: who lacks Hub's tools (issue 2276)", () => {
  it("an agent that listed the tools is not missing them", async () => {
    const h = await sessionless();
    await h.connect();
    expect(await h.missingLater()).toEqual([]);
  });

  it("an agent that has the tools stays so when a later call fails", async () => {
    const h = await sessionless();
    await h.connect();
    h.fault.add("down");
    expect(await h.send("tools/call", 3)).toBe(502);
    h.fault.clear();
    expect(await h.missingLater()).toEqual([]);
  });

  it("an agent that has the tools stays so when it connects again and Hub is down", async () => {
    const h = await sessionless();
    await h.connect();
    h.fault.add("down");
    await h.send("initialize", 4);
    h.fault.clear();
    expect(await h.missingLater()).toEqual([]);
  });

  it("a connection noted before this version is not undone by a failed call", async () => {
    const h = await sessionless();
    noteHubMcpInit(h.r.stateDir, "planner", { ok: true });
    h.fault.add("down");
    await h.send("tools/call", 3);
    h.fault.clear();
    expect(await h.missingLater()).toEqual([]);
  });

  it("a call that works is proof enough", async () => {
    const h = await sessionless();
    await h.initialize();
    await h.send("tools/call", 3);
    expect(await h.missingLater()).toEqual([]);
  });

  it("Hub answered initialize and the agent took nothing after it: missing", async () => {
    const h = await sessionless();
    await h.initialize();
    expect(await h.missingLater()).toEqual(["planner"]);
  });

  it("an agent Hub just answered has a while to use the tools", async () => {
    const h = await sessionless();
    await h.initialize();
    expect(await h.missingLater(HUB_PROOF_MS - 5_000)).toEqual([]);
    expect(await h.missingLater(HUB_PROOF_MS + 5_000)).toEqual(["planner"]);
  });

  it("the agent left while Den read its connect: nothing reaches Hub", async () => {
    const h = await sessionless();
    await h.leaveDuringBody();
    expect(h.toHub.requests).toBe(0);
    expect(readHubMcpInit(h.r.stateDir, "planner")?.ok).toBe(false);
    expect(await h.missingLater()).toEqual(["planner"]);
  });

  it("the tool list failed: missing", async () => {
    const h = await sessionless();
    h.fault.add("tools/list");
    await h.connect();
    expect(await h.missingLater()).toEqual(["planner"]);
  });

  it.each(["hub", "upstream"] as const)(
    "the agent stopped waiting while Den waited on %s: missing",
    async (at) => {
      const h = await sessionless();
      await h.giveUpOnInitialize(at);
      expect(await h.missingLater()).toEqual(["planner"]);
    },
  );

  it("a connect Den can't read, refused by Hub: missing", async () => {
    const h = await sessionless();
    h.fault.add("down");
    await h.post('{"jsonrpc":"2.0","id":1,"method":"initialize",');
    expect(await h.missingLater()).toEqual(["planner"]);
  });

  it("Hub was down as it connected: missing", async () => {
    const h = await sessionless();
    h.fault.add("down");
    await h.send("initialize", 1);
    expect(await h.missingLater()).toEqual(["planner"]);
  });
});
