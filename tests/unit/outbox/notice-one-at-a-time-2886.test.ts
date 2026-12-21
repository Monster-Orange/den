import { describe, expect, it, jest } from "@jest/globals";
import type { AgentsResolved } from "../../../src/agents/deps-cli.js";
import { noticeViaOutbox } from "../../../src/outbox/notice-send.js";
import { listRecords } from "../../../src/shared/agents/records.js";

jest.mock("../../../src/shared/agents/records.js", () => ({
  listRecords: jest.fn(() => [
    { id: "agent-1", recordId: "r1", session: { id: "sess-1" } },
  ]),
}));

const D = { stateDir: () => "/x" } as unknown as AgentsResolved;
const call = (
  send: jest.Mock,
  queued: (a: string, t: string) => Promise<boolean>,
) =>
  (
    noticeViaOutbox as unknown as (
      s: unknown,
      q: unknown,
    ) => (...a: unknown[]) => Promise<boolean>
  )(send, queued)(D, "sess-1", "claude", "notice-1");

describe("one rotation notice at a time per agent (issue 2886)", () => {
  it("a notice already waiting or handed over is not queued again, and is not counted as asked", async () => {
    const send = jest.fn(async () => true);
    const asked = await call(send, async () => true);
    expect(send).not.toHaveBeenCalled();
    expect(asked).toBe(false);
  });

  it("with none waiting, the notice is queued once and counted", async () => {
    const send = jest.fn(async () => true);
    const asked = await call(send, async () => false);
    expect(send).toHaveBeenCalledTimes(1);
    expect(asked).toBe(true);
    expect(listRecords).toHaveBeenCalled();
  });

  it("the check is for this agent and this text", async () => {
    const seen: string[][] = [];
    await call(
      jest.fn(async () => true),
      async (a, t) => (seen.push([a, t]), false),
    );
    expect(seen).toEqual([["agent-1", "notice-1"]]);
  });
});
