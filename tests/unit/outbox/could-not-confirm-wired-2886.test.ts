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
  } as unknown as AgentRecord);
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
          handedAt: now - HANDED_AGO,
        },
      ],
    }),
  );
  const outbox = sharedOutbox(
    {
      stateDir: () => state,
      connectExisting: async () => null,
    } as unknown as AgentsResolved,
    path.join(dir, "home"),
  );
  await outbox.tick(name);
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
});
