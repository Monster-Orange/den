import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, describe, expect, it } from "@jest/globals";
import { askMetrics, mineAsks } from "../../../src/coach/asks.js";

const MIN = 60_000;
const T0 = Date.parse("2026-12-14T12:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();

const tmp: string[] = [];
afterEach(() => {
  for (const d of tmp.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});
function transcript(lines: object[]): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-coach-reply-"));
  tmp.push(d);
  const f = path.join(d, "s1.jsonl");
  fs.writeFileSync(f, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  return f;
}

const send = (at: number, to: string) => ({
  type: "assistant",
  timestamp: iso(at),
  message: {
    content: [
      {
        type: "tool_use",
        id: `tu${at}`,
        name: "SendMessage",
        input: { to, message: "status?" },
      },
    ],
  },
});

const envelope = (tag: string, attrs: string) =>
  `<${tag} ${attrs}>\ndone\n</${tag}>`;
const peer = envelope(
  "cross-session-message",
  'from="uds:/tmp/socks/1.sock" from-name="shop:reviewer" from-mode="bypass"',
);

const asUserTurn = (at: number, body: string) => ({
  type: "user",
  isMeta: true,
  origin: { kind: "peer" },
  timestamp: iso(at),
  message: {
    role: "user",
    content: `Another Claude session sent a message:\n${body}\n\nThis came from another session.`,
  },
});

const asQueuedWhileWorking = (at: number, body: string) => ({
  type: "attachment",
  timestamp: iso(at),
  attachment: {
    type: "queued_command",
    commandMode: "prompt",
    isMeta: true,
    origin: { kind: "peer" },
    prompt: body,
  },
});

const unanswered = async (lines: object[]) =>
  askMetrics([await mineAsks(transcript(lines))], 1).sends_no_reply;

describe("a reply to a send, as the runtime records it", () => {
  it("counts a reply that starts a turn", async () => {
    expect(
      await unanswered([send(T0, "reviewer"), asUserTurn(T0 + MIN, peer)]),
    ).toBe(0);
  });

  it("counts a reply that arrives while the agent is working", async () => {
    expect(
      await unanswered([
        send(T0, "reviewer"),
        asQueuedWhileWorking(T0 + MIN, peer),
      ]),
    ).toBe(0);
  });

  it("counts a helper's reply", async () => {
    expect(
      await unanswered([
        send(T0, "a1b2c3"),
        asUserTurn(T0 + MIN, envelope("agent-message", 'from="a1b2c3"')),
      ]),
    ).toBe(0);
  });

  it("does not count a message another sender's text only quotes", async () => {
    expect(
      await unanswered([
        send(T0, "reviewer"),
        {
          type: "user",
          timestamp: iso(T0 + MIN),
          message: { content: `Look at this log:\n${peer}` },
        },
      ]),
    ).toBe(1);
  });
});

describe("the runtime's own meta turns", () => {
  it("are not the person's prompt and answer no ask", async () => {
    const stats = await mineAsks(
      transcript([
        {
          type: "assistant",
          timestamp: iso(T0),
          message: {
            content: [
              {
                type: "tool_use",
                id: "q1",
                name: "mcp__den__ask_human",
                input: { question: "1. Ship it?" },
              },
            ],
          },
        },
        {
          type: "user",
          isMeta: true,
          timestamp: iso(T0 + MIN),
          message: { content: "Base directory for this skill: /tmp/x" },
        },
      ]),
    );
    expect(stats.prompts).toEqual([]);
    expect(stats.asks[0].answeredAt).toBeUndefined();
  });
});

