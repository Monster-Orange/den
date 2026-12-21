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
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "stuckw-"));
  process.env.CLAUDE_CONFIG_DIR = path.join(dir, "claude");
});

afterAll(() => {
  if (was === undefined) delete process.env.CLAUDE_CONFIG_DIR;
  else process.env.CLAUDE_CONFIG_DIR = was;
  fs.rmSync(dir, { recursive: true, force: true });
});

const lostSecondCopy = async (name: string, mark: (at: string) => object) => {
  const state = path.join(dir, name);
  const token = `0000000${name.length}-aaaa-bbbb-cccc-000000000000`;
  const projects = path.join(dir, "claude", "projects", name);
  fs.mkdirSync(projects, { recursive: true });
  fs.mkdirSync(path.join(state, "agents"), { recursive: true });
  const now = Date.now();
  fs.writeFileSync(
    path.join(projects, `${token}.jsonl`),
    `${JSON.stringify(mark(new Date(now - 2 * HANDED_AGO).toISOString()))}\n`,
  );
  writeRecord(state, {
    id: name,
    recordId: "rec",
    runtime: "claude",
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
          route: "socket",
          handovers: 2,
          incarnation: "rec",
          createdAt: now - HANDED_AGO,
          handedAt: now - HANDED_AGO,
        },
      ],
    }),
  );
  const d = {
    stateDir: () => state,
    connectExisting: async () => null,
  } as unknown as AgentsResolved;
  const outbox = sharedOutbox(d, path.join(dir, "home"));
  await outbox.tick(name);
  const row = outbox.status(name)[0];
  return [row?.state, row?.reason];
};

describe("marks from before the handover, through the real wiring (issue 2886)", () => {
  it("an old enqueue line does not keep the row handed", async () => {
    expect(
      await lostSecondCopy("queued-one", (timestamp) => ({
        type: "queue-operation",
        operation: "enqueue",
        timestamp,
        content: "[den:m1] hello",
      })),
    ).toEqual(["failed", "could-not-confirm"]);
  });

  it("an old held mark does not keep the row handed", async () => {
    expect(
      await lostSecondCopy("held-mark", (timestamp) => ({
        type: "system",
        subtype: "informational",
        timestamp,
        content: "held «den:m1 x»",
      })),
    ).toEqual(["failed", "could-not-confirm"]);
  });
});
