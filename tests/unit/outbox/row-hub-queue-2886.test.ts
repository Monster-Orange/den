import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { SeenDeliveries } from "../../../src/hub-link/hub-delivery.js";
import {
  DeliveryLoop,
  type AgentState,
} from "../../../src/hub-link/hub-delivery-loop.js";
import {
  fileStore,
  outboxFiles,
} from "../../../src/outbox/outbox-file-store.js";
import type { OutboxMsg } from "../../../src/outbox/outbox.js";
import { heldAt } from "../../../src/outbox/hub-queue.js";
import { rowMessages } from "../../../src/outbox/row.js";
import { listedSessions } from "../../../src/sessions/session-routes.js";
import { runtimeName } from "../../../src/shared/agents/cannot-resume.js";
import { readRecord } from "../../../src/shared/agents/records.js";

const AGENT = "hubrow-1";
let dir = "";
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "rbhub2886-"));
  fs.mkdirSync(path.join(dir, "agents"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "agents", `${AGENT}.json`),
    JSON.stringify({
      id: AGENT,
      recordId: "r1",
      workspace: "den",
      runtime: "den-claude",
      resumeToken: "tok-hubrow-1",
      session: { backend: "den-pty", id: "s-hubrow-1" },
      sessionName: "acme-den:hubrow-1",
      stoppedAt: "2026-12-30T10:00:00.000Z",
    }),
  );
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const comment = (id: string) => ({
  id,
  agent: AGENT,
  project: "web",
  thread: {
    kind: "comment",
    id: `th_${id}`,
    url: `https://hub.example.test/a/doc#th_${id}`,
  },
  author: {
    id: "u_me",
    login: "pat",
    name: "Pat Example",
    kind: "person",
    verified: "hub_session",
  },
  body: `comment ${id}`,
  created_at: "2026-11-12T18:00:00Z",
});

async function held(now: () => number = Date.now) {
  const w = { state: "stopped" as AgentState, lost: false };
  const loop = new DeliveryLoop({
    hub: {
      stream: () => {
        throw Object.assign(new Error("no stream"), { kind: "refused" });
      },
      list: async () => [],
      ack: async () => undefined,
    },
    agents: {
      state: async () => w.state,
      cannotResume: () => w.lost,
      instance: () => `${readRecord(dir, AGENT)?.recordId}|den`,
      type: async () => true,
    },
    owner: () => ({ ownerId: "u_me" }),
    now,
    seen: new SeenDeliveries(path.join(dir, "hub", "deliveries-seen.json")),
  });
  for (const id of ["d1", "d2", "d3"]) await loop.take(comment(id));
  return {
    giveUp: async () => {
      w.lost = true;
      await loop.pump();
    },
    remove: async () => {
      w.state = "missing";
      await loop.pump();
    },
  };
}

const newAgentSameName = () => {
  const file = path.join(dir, "agents", `${AGENT}.json`);
  const rec = JSON.parse(fs.readFileSync(file, "utf-8")) as object;
  fs.writeFileSync(file, JSON.stringify({ ...rec, recordId: "r2" }));
};

const sent = (over: Partial<OutboxMsg>): void =>
  fileStore(outboxFiles(dir).messages).save({
    [AGENT]: [
      {
        id: "d1",
        text: "typed",
        sender: { kind: "hub" },
        state: "waiting",
        handovers: 0,
        createdAt: Date.now(),
        ...over,
      },
    ],
  });

const row = () => rowMessages(dir)(AGENT);
const failed = (n: number) => ({
  n,
  reason: "cannot-resume",
  runtime: runtimeName(readRecord(dir, AGENT)!),
});

describe("the Hub queue's messages on the agent's row (issue 2886)", () => {
  it("counts the ones still held as waiting", async () => {
    await held();
    expect(row()).toEqual({ waiting: 3 });
  });

  it("counts the ones given up as failed, with why and the runtime", async () => {
    await (await held()).giveUp();
    expect(row()).toEqual({ failed: failed(3) });
    const rows = listedSessions(
      [],
      {
        stateDir: () => dir,
        dist: () => "acme",
        activeWorkspaces: () => ["den"],
      },
      undefined,
      null,
    );
    expect(rows.find((r) => r.agent === AGENT)?.messages).toEqual({
      failed: failed(3),
    });
  });

  it("counts a message once when the outbox holds it too", async () => {
    await held();
    sent({ id: "d1|d2" });
    expect(row()).toEqual({ waiting: 2 });
  });

  it("drops the failed line once a later message arrives", async () => {
    await (await held()).giveUp();
    const at = Date.now() + 1000;
    sent({ id: "later", state: "delivered", createdAt: at, settledAt: at });
    expect(row()).toBeUndefined();
  });

  it("parses the Hub queue's file once until it changes", async () => {
    const hub = await held();
    const file = path.join(dir, "hub", "deliveries-seen.json");
    const first = heldAt(file);
    expect(heldAt(file)).toBe(first);
    await hub.giveUp();
    expect(heldAt(file)).not.toBe(first);
    expect(heldAt(file).gone).toHaveLength(3);
  });

  it("does not bring a failure back after the outbox forgets what cleared it", async () => {
    const eightDaysAgo = Date.now() - 8 * 86_400_000;
    await (await held(() => eightDaysAgo)).giveUp();
    expect(row()).toBeUndefined();
  });

  it("shows a new agent none of the failures of one before it", async () => {
    await (await held()).giveUp();
    newAgentSameName();
    expect(row()).toBeUndefined();
  });

  it("shows nothing for messages given up because the agent was removed", async () => {
    await (await held()).remove();
    expect(row()).toBeUndefined();
  });

  it("says waiting while the Hub queue still tries a message the outbox failed", async () => {
    await held();
    sent({ state: "failed", reason: "expired", settledAt: Date.now() });
    expect(row()).toEqual({ waiting: 3 });
  });
});
