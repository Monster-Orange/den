import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import * as fs from "node:fs";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import type { AgentsResolved } from "../../../src/agents/deps-cli.js";
import { typeIntoAgent } from "../../../src/outbox/send.js";
import { sharedOutbox } from "../../../src/outbox/shared.js";
import {
  SERVER_AGENT_ID,
  SERVER_SCOPE,
} from "../../../src/shared/agents/server-agent.js";
import {
  writeRecord,
  type AgentRecord,
} from "../../../src/shared/agents/records.js";

const KEY = "k".repeat(64);
const TOKEN = "tok-server-1";
const lines: string[] = [];
let dir = "";
let srv: net.Server;
const was = { route: process.env.DEN_OUTBOX_SOCKET_ROUTE };

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sb2886-"));
  const sock = path.join(dir, "s.sock");
  srv = net.createServer((c) => {
    let buf = "";
    c.on("data", (b) => {
      buf += b.toString();
      const parts = buf.split("\n");
      buf = parts.pop() ?? "";
      lines.push(...parts);
    });
    c.on("error", () => undefined);
  });
  await new Promise<void>((r) => srv.listen(sock, r));
  const sessions = path.join(dir, "home", ".claude", "sessions");
  fs.mkdirSync(sessions, { recursive: true });
  fs.writeFileSync(
    path.join(sessions, "4242.json"),
    JSON.stringify({ pid: 4242, sessionId: TOKEN, messagingSocketPath: sock }),
  );
  fs.writeFileSync(path.join(sessions, "4242.x.key"), KEY);
  fs.mkdirSync(path.join(dir, "state", "agents"), { recursive: true });
  writeRecord(path.join(dir, "state"), {
    id: SERVER_AGENT_ID,
    recordId: "rec-s",
    runtime: "claude",
    workspace: SERVER_SCOPE,
    resumeToken: TOKEN,
    session: { id: "sess-s" },
  } as unknown as AgentRecord);
  delete process.env.DEN_OUTBOX_SOCKET_ROUTE;
});

afterAll(() => {
  srv.close();
  if (was.route !== undefined) process.env.DEN_OUTBOX_SOCKET_ROUTE = was.route;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("the server agent's restart note goes over its session socket by default (issue 2886)", () => {
  it("is handed to the socket as a user line, and nothing is typed into its box", async () => {
    const write = jest.fn();
    const host = {
      list: async () => [
        { ref: { id: "sess-s" }, name: "server", exited: false },
      ],
      scrollback: async () => Buffer.from("working on it"),
      close: () => undefined,
      write,
    };
    const connect = jest.fn(async () => host);
    const d = {
      stateDir: () => path.join(dir, "state"),
      connectExisting: connect,
    } as unknown as AgentsResolved;
    sharedOutbox(d, path.join(dir, "home"));
    expect(await typeIntoAgent(d, SERVER_AGENT_ID, "back-note-marker")).toBe(
      true,
    );
    await new Promise((r) => setTimeout(r, 600));
    const users = lines
      .map(
        (l) => JSON.parse(l) as { type: string; message?: { content: string } },
      )
      .filter((l) => l.type === "user");
    expect(users).toHaveLength(1);
    expect(users[0].message?.content).toContain("back-note-marker");
    expect(write).not.toHaveBeenCalled();
  });
});
