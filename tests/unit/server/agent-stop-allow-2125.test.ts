import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as http from "http";
import type { AddressInfo } from "net";
import * as os from "os";
import * as path from "path";
import { mintActorToken } from "../../../src/sign-in/actor-token.js";
import {
  createApprovalQueue,
  handleApprovalRoutes,
  type HeldActions,
} from "../../../src/approvals/approval-routes.js";
import {
  setPrincipal,
  type GuardResult,
  type Principal,
} from "../../../src/sign-in/request-guard.js";
import { heldActionsPlus } from "../../../src/agents/agent-stop-held.js";
import { policyFor } from "../../../src/approvals/approval-policy.js";

const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "den-apstop-"));
const ran: Record<string, unknown>[] = [];
const actions: HeldActions = {
  other_write: {
    check: (a) => ({
      ok: true,
      args: { ...a },
      summary: "other",
      params: {},
      details: [],
      selfEnd: true,
      own: true,
    }),
    run: async (a) => {
      ran.push({ ...a });
      return { ok: true };
    },
  },
  agent_stop: {
    check: (a, who) => {
      const list = a.agents as { agent: string }[];
      const own = list.length === 1 && list[0].agent === who?.agent;
      return {
        ok: true,
        args: { agents: list, remove: a.remove === true },
        summary: "stop agents",
        params: { count: String(list.length) },
        details: [],
        ...(own ? { selfEnd: true } : {}),
      };
    },
    run: async (a) => {
      ran.push({ ...a });
      return { ok: true };
    },
  },
};
const queue = createApprovalQueue(actions, () => stateDir);
let server: http.Server;
let base = "";

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const id = req.headers["x-test-agent"];
    const p: Principal =
      typeof id === "string"
        ? {
            kind: "agent",
            actor: `agent:${id}`,
            workspace: "north",
            grants: [],
            session: { name: `acme-north:${id}` },
          }
        : { kind: "person-browser", session: "s1" };
    setPrincipal(req, p);
    const guard = {
      ok: true,
      principal: p,
      via: "loopback",
      beyond: false,
      session: null,
    } as unknown as Extract<GuardResult, { ok: true }>;
    void handleApprovalRoutes(
      req,
      res,
      new URL(req.url!, "http://x").pathname,
      guard,
      { queue, actions },
    ).then((handled) => {
      if (!handled) {
        res.writeHead(404);
        res.end();
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, "localhost", r));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
  mintActorToken(stateDir, {
    agentId: "w1",
    workspace: "north",
    sessionName: "acme-north:w1",
  });
});
afterAll(async () => {
  await new Promise((r) => server.close(r));
  fs.rmSync(stateDir, { recursive: true, force: true });
});

async function ask(args: Record<string, unknown>) {
  const r = await fetch(`${base}/api/approvals`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-test-agent": "w1" },
    body: JSON.stringify({ action: "agent_stop", args }),
  });
  expect(r.status).toBe(202);
  return (await r.json()) as { id: string; state: string };
}

describe("issue 2125: agent_stop through the approval queue", () => {
  it("an agent naming only itself runs at once, with no Allow", async () => {
    ran.length = 0;
    const a = await ask({
      agents: [{ agent: "w1", reason: "merged" }],
      remove: true,
    });
    expect(a.state).toBe("done");
    expect(ran).toEqual([
      { agents: [{ agent: "w1", reason: "merged" }], remove: true },
    ]);
  });

  it("another held action returning the self-end key is never auto-allowed", async () => {
    ran.length = 0;
    const r = await fetch(`${base}/api/approvals`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-test-agent": "w1" },
      body: JSON.stringify({ action: "other_write", args: {} }),
    });
    const a = (await r.json()) as { state: string };
    expect(a.state).toBe("pending");
    expect(ran).toEqual([]);
  });

  it("a batch, even with its own id in it, waits for the person's Allow", async () => {
    ran.length = 0;
    const a = await ask({
      agents: [
        { agent: "w1", reason: "merged" },
        { agent: "w2", reason: "merged" },
      ],
    });
    expect(a.state).toBe("pending");
    expect(ran).toEqual([]);
    const b = await ask({ agents: [{ agent: "w2", reason: "merged" }] });
    expect(b.state).toBe("pending");
    expect(ran).toEqual([]);
  });

  it("is a held write, routine, and never one of the critical areas", () => {
    expect(policyFor("agent_stop", { mode: "strict" }).from).not.toMatch(
      /deletes|secrets|money/,
    );
  });

  it("agent_stop is one of Den's held actions", async () => {
    const f = heldActionsPlus(() => undefined, {} as never);
    expect(Object.hasOwn(f, "agent_stop")).toBe(true);
  });
});
