import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as http from "http";
import type { AddressInfo } from "net";
import * as os from "os";
import * as path from "path";
import { mintActorToken } from "../../../src/sign-in/actor-token.js";
import { writeRecord } from "../../../src/shared/agents/records.js";
import type { AgentRecord } from "../../../src/shared/agents/records.js";
import {
  createApprovalQueue,
  handleApprovalRoutes,
  type HeldActions,
} from "../../../src/approvals/approval-routes.js";
import { decisionTeller } from "../../../src/approvals/decision-notice.js";
import { DeliveryLoop } from "../../../src/hub-link/hub-delivery-loop.js";
import { SeenDeliveries } from "../../../src/hub-link/hub-delivery.js";
import {
  setPrincipal,
  type GuardResult,
  type Principal,
} from "../../../src/sign-in/request-guard.js";
import {
  APPROVE_KEY_HEADER,
  approveKeyHash,
} from "../../../src/sign-in/web-session.js";

const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "den-2385-"));
const KEY = "k".repeat(43);
const AGENTS = ["al", "fay", "lu", "dee", "ex", "bo", "pol", "fi"];
const SECRET = "ghp_" + "a1B2c3D4e5F6a1B2c3D4e5F6a1B2c3D4e5F6";

const states = new Map<string, "idle" | "stopped" | "missing">();
const typed: { agent: string; text: string }[] = [];
const fallback: { agent: string; text: string }[] = [];
let relayUp = true;

const loop = new DeliveryLoop({
  hub: {
    stream: () => (async function* () {})(),
    list: async () => [],
    ack: async () => undefined,
  },
  agents: {
    state: async (id) => states.get(id) ?? "idle",
    type: async (agent, text) => {
      typed.push({ agent, text });
      return true;
    },
  },
  owner: () => null,
  seen: new SeenDeliveries(path.join(stateDir, "seen.json")),
});

const teller = decisionTeller({
  relay: async (dv) => (relayUp ? loop.takeLocal(dv) : false),
  seen: (id) => loop.seenLocal(id),
  landed: (id) => loop.landedLocal(id),
  fallback: async (agent, text) => {
    fallback.push({ agent, text });
    return "told";
  },
  projectOf: () => "north",
});

let nextResult: Record<string, unknown> = { ok: true };
const actions = {
  setting_change: {
    check: (a: Record<string, unknown>) => ({
      ok: true,
      args: a,
      summary: "change a setting",
      params: {},
      details: [],
    }),
    run: async () => nextResult,
  },
} as unknown as HeldActions;

let clock = Date.parse("2026-12-08T10:00:00.000Z");
const queue = createApprovalQueue(actions, () => stateDir, {
  now: () => clock,
  ttlMs: 60_000,
  onExpire: (a) => void teller.expired(a),
});

let server: http.Server;
let base = "";
let auto = false;

beforeAll(async () => {
  for (const id of AGENTS) {
    writeRecord(stateDir, {
      id,
      persona: id,
      runtime: "den-claude",
      cwd: stateDir,
      session: { backend: "den-pty", id: `s-${id}` },
      sessionName: `acme-north:${id}`,
      startedAt: "2026-11-24T09:00:00.000Z",
      workspace: "north",
    } as AgentRecord);
    mintActorToken(stateDir, {
      agentId: id,
      workspace: "north",
      sessionName: `acme-north:${id}`,
    });
  }
  server = http.createServer((req, res) => {
    const agent = req.headers["x-test-agent"];
    const p = (
      typeof agent === "string"
        ? {
            kind: "agent",
            actor: `agent:${agent}`,
            workspace: "north",
            grants: [],
            session: { name: `acme-north:${agent}` },
          }
        : { kind: "person-browser", session: "s1" }
    ) as Principal;
    setPrincipal(req, p);
    const guard = {
      ok: true,
      principal: p,
      via: "loopback",
      beyond: false,
      session: { key: "s1", csrf: "c", approveKeyHash: approveKeyHash(KEY) },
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
        autoAllow: () => (auto ? "test" : null),
        decided: (a, by) => void teller.decided(a, by),
      },
    )
      .then((handled) => {
        if (handled === false) {
          res.writeHead(404);
          res.end("{}");
        }
      })
      .catch((e) => {
        console.warn("route threw", e);
        res.writeHead(500);
        res.end("{}");
      });
  });
  await new Promise<void>((r) => server.listen(0, "localhost", r));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((r) => server.close(r));
  fs.rmSync(stateDir, { recursive: true, force: true });
});

const post = (url: string, body: unknown, headers: Record<string, string>) =>
  fetch(`${base}${url}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

async function ask(agent: string): Promise<string> {
  const r = await post(
    "/api/approvals",
    {
      action: "setting_change",
      args: { key: "a.b", value: 1 },
      ask: true,
      note: "why",
    },
    { "x-test-agent": agent },
  );
  const body = (await r.json()) as { id?: string };
  if (!body.id) throw new Error(JSON.stringify(body));
  return body.id;
}

const decide = (id: string, decision: "allow" | "deny") =>
  post(
    `/api/approvals/${id}/decide`,
    { decision },
    { [APPROVE_KEY_HEADER]: KEY },
  );

async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  await loop.pump();
}

interface Held {
  held_id: string;
  kind: string;
  decision: string;
  by: string | null;
  at: string;
  note: string | null;
  asked: string;
  result_url: string | null;
  result?: Record<string, unknown>;
}

function heldIn(text: string): Held[] {
  return text
    .split("\n")
    .filter((l) => l.startsWith("held: "))
    .map((l) => JSON.parse(l.slice("held: ".length)) as Held);
}

const typedFor = (id: string) =>
  typed.flatMap((t) =>
    heldIn(t.text)
      .filter((h) => h.held_id === id)
      .map((h) => ({ agent: t.agent, held: h, text: t.text })),
  );

describe("issue 2385: the asking agent is told how its held request ended", () => {
  it("Allow: the agent's session gets the decision and the call's result, never a secret", async () => {
    nextResult = {
      ok: true,
      value: "on",
      apiToken: "plain-looking-value",
      note_out: `see ${SECRET}`,
      once: { code: "one-time-value" },
      forAsker: { token: "asker-only-value" },
    };
    const id = await ask("al");
    expect((await decide(id, "allow")).status).toBe(200);
    await settle();
    const got = typedFor(id);
    expect(got).toHaveLength(1);
    expect(got[0].agent).toBe("al");
    expect(got[0].held).toMatchObject({
      held_id: id,
      kind: "setting_change",
      decision: "allowed",
      note: null,
      result_url: null,
      result: { ok: true, value: "on", read_with: "approval_check" },
    });
    expect(got[0].held.by).toBe(os.userInfo().username);
    expect(got[0].held.at).toBe(new Date(clock).toISOString());
    expect(typeof got[0].held.asked).toBe("string");
    for (const hidden of [
      SECRET,
      "plain-looking-value",
      "one-time-value",
      "asker-only-value",
    ])
      expect(got[0].text).not.toContain(hidden);
  });

  it("Allow of a call that failed: ok is false and the error is there", async () => {
    nextResult = { ok: false, error: "E_NO_SUCH_KEY" };
    const id = await ask("fay");
    await decide(id, "allow");
    await settle();
    expect(typedFor(id).map((g) => g.held.result)).toEqual([
      { ok: false, error: "E_NO_SUCH_KEY" },
    ]);
  });

  it("a very large result is cut to ok and a pointer to approval_check", async () => {
    nextResult = { ok: true, rows: Array(20).fill("x".repeat(500)) };
    const id = await ask("lu");
    await decide(id, "allow");
    await settle();
    expect(typedFor(id)[0].held.result).toEqual({
      ok: true,
      read_with: "approval_check",
    });
  });

  it("Deny: decision denied, no result; a repeated click tells nobody twice", async () => {
    const id = await ask("dee");
    await decide(id, "deny");
    await decide(id, "deny");
    await settle();
    await settle();
    const got = typedFor(id);
    expect(got).toHaveLength(1);
    expect(got[0].held.decision).toBe("denied");
    expect(got[0].held.result).toBeUndefined();
  });

  it("Expired: decision expired, nobody decided", async () => {
    const id = await ask("ex");
    clock += 61_000;
    queue.pending();
    await settle();
    const got = typedFor(id);
    expect(got).toHaveLength(1);
    expect(got[0].held).toMatchObject({ decision: "expired", by: null });
  });

  it("a stopped agent: held, then typed on start, exactly once", async () => {
    const id = await ask("bo");
    states.set("bo", "stopped");
    await decide(id, "deny");
    await settle();
    expect(typedFor(id)).toHaveLength(0);
    expect(teller.due()).toContain("bo");
    states.set("bo", "idle");
    await settle();
    await settle();
    expect(typedFor(id)).toHaveLength(1);
    expect(teller.due()).not.toContain("bo");
  });

  it("a policy run at once (no person) types nothing", async () => {
    auto = true;
    try {
      const r = await post(
        "/api/approvals",
        { action: "setting_change", args: { key: "a.b", value: 2 } },
        { "x-test-agent": "pol" },
      );
      const { id } = (await r.json()) as { id: string };
      await settle();
      expect(typedFor(id)).toHaveLength(0);
    } finally {
      auto = false;
    }
  });

  it("when the delivery queue can't take it, the direct path does", async () => {
    relayUp = false;
    try {
      const id = await ask("fi");
      await decide(id, "deny");
      await settle();
      expect(typedFor(id)).toHaveLength(0);
      expect(
        fallback.flatMap((f) =>
          heldIn(f.text).map((h) => [f.agent, h.held_id]),
        ),
      ).toContainEqual(["fi", id]);
    } finally {
      relayUp = true;
    }
  });
});
