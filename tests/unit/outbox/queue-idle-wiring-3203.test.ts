import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { AgentsResolved } from "../../../src/agents/deps-cli.js";
import {
  writeRecord,
  type AgentRecord,
} from "../../../src/shared/agents/records.js";

let state = "busy";
jest.mock("../../../src/outbox/typing-deps.js", () => ({
  inputStateOf: async () => state,
  typingDeps: () => ({}),
}));
type Shared = typeof import("../../../src/outbox/shared.js");
let outboxFiles: Shared["outboxFiles"];
let sharedOutbox: Shared["sharedOutbox"];
beforeAll(async () => {
  ({ outboxFiles, sharedOutbox } = await import("../../../src/outbox/shared.js"));
});

const was = process.env.CLAUDE_CONFIG_DIR;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "idle3203-"));
process.env.CLAUDE_CONFIG_DIR = path.join(dir, "claude");

afterAll(() => {
  if (was === undefined) delete process.env.CLAUDE_CONFIG_DIR;
  else process.env.CLAUDE_CONFIG_DIR = was;
  fs.rmSync(dir, { recursive: true, force: true });
});

const afterTick = async (name: string, agentState: string) => {
  state = agentState;
  const home = path.join(dir, name);
  const token = `${name}-aaaa-bbbb-cccc-000000000000`;
  const projects = path.join(dir, "claude", "projects", name);
  fs.mkdirSync(projects, { recursive: true });
  fs.mkdirSync(path.join(home, "agents"), { recursive: true });
  const handedAt = Date.now() - 200_000;
  const queued = (content?: string, operation = "enqueue") =>
    JSON.stringify({
      type: "queue-operation",
      operation,
      timestamp: new Date(handedAt + 1000).toISOString(),
      content,
    });
  fs.writeFileSync(
    path.join(projects, `${token}.jsonl`),
    `${[queued("left over"), queued("hello"), queued(undefined, "dequeue")].join("\n")}\n`,
  );
  writeRecord(home, {
    id: name,
    recordId: "rec",
    runtime: "claude",
    workspace: "w",
    resumeToken: token,
  } as unknown as AgentRecord);
  fs.writeFileSync(
    outboxFiles(home).messages,
    JSON.stringify({
      [name]: [
        {
          id: "m1",
          text: "hello",
          sender: { kind: "person" },
          state: "handed",
          route: "socket",
          handovers: 1,
          incarnation: "rec",
          createdAt: handedAt,
          handedAt,
        },
      ],
    }),
  );
  const d = {
    stateDir: () => home,
    connectExisting: async () => null,
  } as unknown as AgentsResolved;
  const outbox = sharedOutbox(d, path.join(dir, "user"));
  await outbox.tick(name);
  return outbox.status(name)[0]?.state;
};

describe("issue 3203: an idle agent has nothing queued, through the real wiring", () => {
  it("keeps holding while the agent is busy", async () => {
    expect(await afterTick("busyone", "busy")).toBe("handed");
  });

  it("lets go once the agent is idle, whatever the queue records say", async () => {
    expect(await afterTick("idleone", "idle")).toBe("sent-not-confirmed");
  });
});
