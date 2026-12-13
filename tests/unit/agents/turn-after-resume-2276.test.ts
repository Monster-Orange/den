import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { transcriptBusy } from "../../../src/shared/agents/conversations.js";

const RESUMED = Date.parse("2026-01-02T10:00:00.000Z");
const at = (ms: number) => new Date(RESUMED + ms).toISOString();

let dir: string;
let n = 0;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-turn-2276-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

function busy(...records: object[]): boolean | null {
  const file = path.join(dir, `${++n}.jsonl`);
  fs.writeFileSync(
    file,
    records.map((r) => JSON.stringify(r)).join("\n") + "\n",
  );
  return transcriptBusy(file, RESUMED + 3_600_000, undefined, 1 << 20, RESUMED);
}

const said = (ms: number, stop: "end_turn" | "tool_use") => ({
  type: "assistant",
  timestamp: at(ms),
  message: { stop_reason: stop, content: [{ type: "text", text: "x" }] },
});

const notification = (ms: number, more: object = {}) => ({
  type: "user",
  timestamp: at(ms),
  origin: { kind: "task-notification" },
  promptSource: "system",
  ...more,
  message: { content: "<task-notification>x</task-notification>" },
});

const noTurn = { queueTranscriptOnly: true };

describe("issue 2276: a resume's notification that starts no turn", () => {
  it("written just after the resume, never answered: idle", () => {
    expect(busy(said(-60_000, "end_turn"), notification(500, noTurn))).toBe(
      false,
    );
  });

  it("a turn the restart cut off, then such a notification: idle", () => {
    expect(busy(said(-60_000, "tool_use"), notification(500, noTurn))).toBe(
      false,
    );
  });

  it("a notification mid-session with its answer still coming: busy", () => {
    expect(busy(said(60_000, "end_turn"), notification(120_000))).toBe(true);
  });

  it("a resumed agent answering one: busy until its turn ends", () => {
    const answering = [notification(500), said(2_000, "tool_use")];
    expect(busy(...answering)).toBe(true);
    expect(busy(...answering, said(9_000, "end_turn"))).toBe(false);
  });

  it("a turn running since the resume stays busy, whatever notes follow", () => {
    expect(busy(said(2_000, "tool_use"), notification(3_000, noTurn))).toBe(
      true,
    );
  });
});
