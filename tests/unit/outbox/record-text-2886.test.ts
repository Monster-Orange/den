import { afterAll, describe, expect, it } from "@jest/globals";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { recordCountText } from "../../../src/outbox/record-reader.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rt2886-"));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
const line = (o: object) => JSON.stringify(o);
const file = path.join(dir, "t.jsonl");

describe("counting a person's line in the record by its exact text (issue 2886)", () => {
  it("counts user lines whose text is equal, after the time, and nothing else", () => {
    fs.writeFileSync(
      file,
      [
        line({
          type: "user",
          timestamp: "2026-12-18T10:00:00.000Z",
          message: { role: "user", content: "same" },
        }),
        line({
          type: "user",
          timestamp: "2026-12-18T10:00:10.000Z",
          message: { role: "user", content: "same" },
        }),
        line({
          type: "user",
          timestamp: "2026-12-18T10:00:11.000Z",
          message: { role: "user", content: [{ type: "text", text: "same" }] },
        }),
        line({
          type: "user",
          timestamp: "2026-12-18T10:00:12.000Z",
          message: { role: "user", content: "same and more" },
        }),
        line({
          type: "assistant",
          timestamp: "2026-12-18T10:00:13.000Z",
          message: { content: "same" },
        }),
        line({
          type: "attachment",
          attachment: { type: "queued_command", prompt: "same" },
        }),
      ].join("\n"),
    );
    const at = Date.parse("2026-12-18T10:00:05.000Z");
    expect(recordCountText(file, "same", at)).toBe(2);
    expect(recordCountText(file, "same", 0)).toBe(3);
    expect(recordCountText(file, "", 0)).toBe(0);
    expect(recordCountText(path.join(dir, "none.jsonl"), "same", 0)).toBe(0);
  });
});
