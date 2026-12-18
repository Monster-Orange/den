import { describe, expect, it, jest } from "@jest/globals";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { AgentsResolved } from "../../../src/agents/deps-cli.js";
import { noticeViaOutbox } from "../../../src/outbox/notice-send.js";
import {
  writeRecord,
  type AgentRecord,
} from "../../../src/shared/agents/records.js";

describe("a rotation notice is sent through the outbox, not typed (issue 2886)", () => {
  it("hands the text to the outbox for the agent that owns the session, as Den's own notice", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "n2886-send-"));
    const rec = {
      id: "den-worker-1",
      recordId: "rec-1",
      runtime: "claude",
      workspace: "w",
      session: { id: "sess-1" },
    } as unknown as AgentRecord;
    writeRecord(dir, rec);
    const d = { stateDir: () => dir } as unknown as AgentsResolved;
    const send = jest.fn(async () => true as boolean | "not-ready");
    const ok = await noticeViaOutbox(send as never)(
      d,
      "sess-1",
      "claude",
      "notice text",
    );
    expect(ok).toBe(true);
    expect(send).toHaveBeenCalledWith(d, "den-worker-1", "notice text", {
      onDraft: "refuse",
      recordId: "rec-1",
      sender: { kind: "den" },
    });
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("answers false for a session no agent owns, and sends nothing", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "n2886-send-"));
    const d = { stateDir: () => dir } as unknown as AgentsResolved;
    const send = jest.fn(async () => true as boolean | "not-ready");
    expect(await noticeViaOutbox(send as never)(d, "nope", "claude", "x")).toBe(
      false,
    );
    expect(send).not.toHaveBeenCalled();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
