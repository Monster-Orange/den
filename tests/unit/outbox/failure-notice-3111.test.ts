import { describe, expect, it, jest } from "@jest/globals";
import { failureNotice, noticeViaOutbox } from "../../../src/outbox/notice.js";
import type { OutboxMsg, Sender } from "../../../src/outbox/outbox.js";

const failed = (sender: Sender): OutboxMsg => ({
  id: "m1",
  text: "hello",
  sender,
  state: "failed",
  reason: "no-route",
  handovers: 0,
  createdAt: 0,
});

describe("the failure notice goes through the outbox, never typed raw (issue 3111)", () => {
  it("a failed message from an agent sends the notice to that agent through the outbox", async () => {
    const queue = {
      send: jest.fn((_a: string, _t: string, _s: Sender) => "n1"),
      tick: jest.fn(async (_a: string) => undefined),
    };
    const msg = failed({ kind: "agent", name: "den-worker-9" });
    noticeViaOutbox(queue)("den-worker-1", msg);
    await new Promise((r) => setImmediate(r));
    expect(queue.send).toHaveBeenCalledWith(
      "den-worker-9",
      failureNotice("den-worker-1", msg),
      { kind: "den" },
    );
    expect(queue.tick).toHaveBeenCalledWith("den-worker-9");
  });

  it("a failed message from anyone but an agent sends nothing", async () => {
    const queue = {
      send: jest.fn((_a: string, _t: string, _s: Sender) => "n1"),
      tick: jest.fn(async (_a: string) => undefined),
    };
    for (const s of [
      { kind: "person" },
      { kind: "hub" },
      { kind: "den" },
    ] as Sender[])
      noticeViaOutbox(queue)("den-worker-1", failed(s));
    await new Promise((r) => setImmediate(r));
    expect(queue.send).not.toHaveBeenCalled();
  });

  it("the shared outbox no longer types the failure notice raw", () => {
    const src = require("node:fs").readFileSync(
      require("node:path").join(process.cwd(), "src/outbox/shared.ts"),
      "utf8",
    ) as string;
    expect(src).not.toMatch(
      /onFailed:\s*noticeSender\(\(agent, text\) => typeRaw/,
    );
  });
});
