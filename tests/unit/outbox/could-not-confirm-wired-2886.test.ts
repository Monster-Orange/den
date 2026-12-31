import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { AgentsResolved } from "../../../src/agents/deps-cli.js";
import { outboxFiles, sharedOutbox } from "../../../src/outbox/shared.js";
import {
  writeRecord,
  type AgentRecord,
} from "../../../src/shared/agents/records.js";

const HANDED_AGO = 200_000;
const was = process.env.CLAUDE_CONFIG_DIR;
let dir = "";

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-cncw-"));
  process.env.CLAUDE_CONFIG_DIR = path.join(dir, "claude");
});

afterAll(() => {
  if (was === undefined) delete process.env.CLAUDE_CONFIG_DIR;
  else process.env.CLAUDE_CONFIG_DIR = was;
  fs.rmSync(dir, { recursive: true, force: true });
});

const tickTyped = async (
  name: string,
  token: string,
  inRecord: string,
  handovers: number,
  o: { runningIn?: string; after?: number; unlisted?: true; thenIn?: string } = {},
) => {
  const state = path.join(dir, name);
  const projects = path.join(dir, "claude", "projects", name);
  fs.mkdirSync(projects, { recursive: true });
  fs.mkdirSync(path.join(state, "agents"), { recursive: true });
  const now = Date.now();
  fs.writeFileSync(
    path.join(projects, `${token}.jsonl`),
    `${JSON.stringify({
      type: "user",
      timestamp: new Date(now - HANDED_AGO).toISOString(),
      message: { role: "user", content: `[den:${inRecord}] hello` },
    })}\n`,
  );
  writeRecord(state, {
    id: name,
    recordId: "rec",
    runtime: "den-claude",
    workspace: "w",
    resumeToken: token,
    session: { id: `s-${name}` },
  } as unknown as AgentRecord);
  if (o.after)
    fs.appendFileSync(
      path.join(projects, `${token}.jsonl`),
      `${JSON.stringify({
        type: "assistant",
        timestamp: new Date(now).toISOString(),
        message: { role: "assistant", content: "x".repeat(o.after) },
      })}\n`.repeat(2),
    );
  if (o.runningIn) {
    const sessions = path.join(dir, "claude", "sessions");
    fs.rmSync(sessions, { recursive: true, force: true });
    fs.mkdirSync(sessions, { recursive: true });
    fs.writeFileSync(
      path.join(sessions, `${process.pid}.json`),
      JSON.stringify({ pid: process.pid, sessionId: o.runningIn }),
    );
  }
  const host = {
    list: async () => [{ ref: { id: `s-${name}` }, name, exited: false }],
    scrollback: async () => Buffer.from("working on it"),
    close: () => undefined,
    write: () => undefined,
  };
  fs.writeFileSync(
    outboxFiles(state).messages,
    JSON.stringify({
      [name]: [
        {
          id: "m1",
          text: "hello",
          sender: { kind: "den" },
          state: "handed",
          route: "typing",
          handovers,
          incarnation: "rec",
          createdAt: now - HANDED_AGO,
          handedAt: o.thenIn ? now : now - HANDED_AGO,
          ...(o.unlisted ? { unlistedAt: now - HANDED_AGO } : {}),
        },
      ],
    }),
  );
  const outbox = sharedOutbox(
    {
      stateDir: () => state,
      connectExisting: async () => (o.runningIn ? host : null),
    } as unknown as AgentsResolved,
    path.join(dir, "home"),
  );
  await outbox.tick(name);
  if (o.thenIn) {
    fs.writeFileSync(
      path.join(dir, "claude", "sessions", `${process.pid}.json`),
      JSON.stringify({ pid: process.pid, sessionId: o.thenIn }),
    );
    await outbox.tick(name);
  }
  return outbox.status(name)[0];
};

describe("Den's own wiring reads a Claude agent's record (issue 2886)", () => {
  it("a typed copy that is in the record is delivered", async () => {
    const row = await tickTyped(
      "found",
      "00000001-aaaa-bbbb-cccc-000000000000",
      "m1",
      1,
    );
    expect(row?.state).toBe("delivered");
  });

  it("a second typed copy that is not there fails as could-not-confirm", async () => {
    const row = await tickTyped(
      "lost",
      "00000002-aaaa-bbbb-cccc-000000000000",
      "other",
      2,
    );
    expect(row).toMatchObject({
      state: "failed",
      reason: "could-not-confirm",
    });
  });

  it("after /clear the agent is in another file: sent, not confirmed, never typed again", async () => {
    const row = await tickTyped(
      "cleared",
      "00000003-aaaa-bbbb-cccc-000000000000",
      "other",
      1,
      {
        runningIn: "00000009-aaaa-bbbb-cccc-000000000000",
        unlisted: true,
      },
    );
    expect(row).toMatchObject({ state: "sent-not-confirmed", handovers: 1 });
  });

  it("a record that grew past what Den reads ends sent, not confirmed", async () => {
    const token = "00000004-aaaa-bbbb-cccc-000000000000";
    const row = await tickTyped("grown", token, "m1", 1, {
      runningIn: token,
      after: 1_200_000,
    });
    expect(row).toMatchObject({ state: "sent-not-confirmed", handovers: 1 });
  });

  it("a running agent still in its file is not treated as moved", async () => {
    const token = "00000005-aaaa-bbbb-cccc-000000000000";
    const row = await tickTyped("same", token, "other", 2, {
      runningIn: token,
    });
    expect(row).toMatchObject({
      state: "failed",
      reason: "could-not-confirm",
    });
  });

  it("just restarted and not listed yet: stays handed, not typed, not ended", async () => {
    const row = await tickTyped(
      "starting",
      "00000006-aaaa-bbbb-cccc-000000000000",
      "other",
      1,
      { runningIn: "00000009-aaaa-bbbb-cccc-000000000000" },
    );
    expect(row).toMatchObject({ state: "handed", handovers: 1 });
    expect(row?.unlistedAt).toBeDefined();
  });

  it("the process that listed the agent's id now lists another: ended at once", async () => {
    const token = "00000007-aaaa-bbbb-cccc-000000000000";
    const row = await tickTyped("swapped", token, "other", 1, {
      runningIn: token,
      thenIn: "00000009-aaaa-bbbb-cccc-000000000000",
    });
    expect(row).toMatchObject({ state: "sent-not-confirmed", handovers: 1 });
  });
});
