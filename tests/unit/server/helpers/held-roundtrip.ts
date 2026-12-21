import * as http from "http";
import type { AddressInfo } from "net";
import {
  createApprovalQueue,
  handleApprovalRoutes,
  type HeldActions,
} from "../../../../src/approvals/approval-routes.js";
import { mintActorToken } from "../../../../src/sign-in/actor-token.js";
import {
  setPrincipal,
  type GuardResult,
  type Principal,
} from "../../../../src/sign-in/request-guard.js";
import {
  APPROVE_KEY_HEADER,
  approveKeyHash,
} from "../../../../src/sign-in/web-session.js";

const APPROVE_KEY = "k".repeat(43);
const servers: http.Server[] = [];

export async function closeHeld(): Promise<void> {
  for (const s of servers.splice(0)) await new Promise((done) => s.close(done));
}

export async function held(
  actions: HeldActions,
  stateDir: string,
  workspace: string,
  extra: Partial<Parameters<typeof handleApprovalRoutes>[4]> = {},
) {
  const queue = createApprovalQueue(actions, () => stateDir);
  const server = http.createServer((req, res) => {
    const asker = req.headers["x-test-agent"];
    const p: Principal =
      typeof asker === "string"
        ? {
            kind: "agent",
            actor: `agent:${asker}`,
            workspace,
            grants: [],
            session: { name: `acme-${workspace}:${asker}` },
          }
        : { kind: "person-browser", session: "s1" };
    setPrincipal(req, p);
    const guard = {
      ok: true,
      principal: p,
      via: "loopback",
      beyond: false,
      session: {
        key: "s1",
        csrf: "c",
        approveKeyHash: approveKeyHash(APPROVE_KEY),
      },
    } as unknown as Extract<GuardResult, { ok: true }>;
    void handleApprovalRoutes(
      req,
      res,
      new URL(req.url!, "http://x").pathname,
      guard,
      {
        queue,
        actions,
        enabled: () => true,
        changed: () => undefined,
        ...extra,
      },
    ).then((handled) => {
      if (!handled) {
        res.writeHead(404);
        res.end();
      }
    });
  });
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, "localhost", done));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  const post = async (url: string, body: unknown, asker?: string) => {
    const res = await fetch(`${base}${url}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(asker
          ? { "x-test-agent": asker }
          : { [APPROVE_KEY_HEADER]: APPROVE_KEY }),
      },
      body: JSON.stringify(body),
    });
    return (await res.json()) as { id: string; state: string };
  };
  return {
    queue,
    ask: (asker: string, action: string, args: Record<string, unknown>) => {
      mintActorToken(stateDir, {
        agentId: asker,
        workspace,
        sessionName: `acme-${workspace}:${asker}`,
      });
      return post("/api/approvals", { action, args }, asker);
    },
    allow: (id: string) =>
      post(`/api/approvals/${id}/decide`, { decision: "allow" }),
  };
}
