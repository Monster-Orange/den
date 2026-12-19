import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "@jest/globals";
import { atInputPrompt } from "../../../src/agents/screen-dialog.js";
import { getRuntime } from "../../../src/shared/agents/runtimes.js";
import {
  registerRuntime,
  unregisterRuntime,
} from "../../../src/shared/agents/runtime.js";
import { claudePane } from "../../../src/sessions/replay-end.js";
import {
  writeRecord,
  type AgentRecord,
} from "../../../src/shared/agents/records.js";

const RULE = "\u2500".repeat(40);
const at = (screen: string) =>
  atInputPrompt(`\x1b[2J\x1b[H${screen}`, "den-claude");
const boxed = (line: string, below = "  ? for shortcuts") =>
  `done\r\n${RULE}\r\n${line}\r\n${RULE}\r\n${below}`;

describe("where kept keys may go: Claude's own input box", () => {
  it("is taken with its footer, empty or with words, in both box styles", () => {
    for (const s of [
      boxed("> "),
      boxed("\u276f half a sentence"),
      boxed(
        "> ",
        "  ? for shortcuts    \u23f5\u23f5 accept edits on (shift+tab to cycle)",
      ),
      `\u256d${RULE}\u256e\r\n\u2502 > Try it   \u2502\r\n\u2570${RULE}\u256f\r\n  ? for shortcuts`,
    ])
      expect([s, at(s)]).toEqual([s, true]);
  });

  it("is taken when Claude prints the agent's name in the top line", () => {
    const raw = readFileSync(
      "tests/fixtures/claude-code-screens/5-input-prompt-named.raw",
      "utf8",
    );
    expect(raw).toContain("probe-3168");
    expect(atInputPrompt(raw, "den-claude")).toBe(true);
  });

  it("needs a line both above and below the mark", () => {
    for (const screen of [
      `done\r\n${RULE}\r\n> `,
      `done\r\n> \r\n${RULE}\r\n  ? for shortcuts`,
    ])
      expect([screen, at(screen)]).toEqual([screen, false]);
  });

  it("is not another runtime's screen, even one that reads prompts as Claude does", () => {
    const screen = `\x1b[2J\x1b[H${boxed("> ")}`;
    registerRuntime({ ...getRuntime("den-claude")!, id: "like-claude" });
    try {
      expect(atInputPrompt(screen, "den-claude")).toBe(true);
      expect(atInputPrompt(screen, "like-claude")).toBe(false);
    } finally {
      unregisterRuntime("like-claude");
    }
  });

  it("is not a question that only looks like a prompt", () => {
    for (const s of [
      `${RULE}\r\n Leave the page\r\n\r\n   Stay\r\n \u276f Leave\r\n`,
      "Delete it?\r\n\u276f Yes, delete",
      "Delete it?\r\n\u276f Yes   No",
      "Delete everything? [y/N]\r\n> ",
      boxed("> ", "Delete everything? [y/N]"),
      boxed("> ", "Password:"),
      boxed("> ", "one\r\ntwo\r\nthree\r\nfour"),
    ])
      expect([s, at(s)]).toEqual([s, false]);
  });
});

describe("what the pane is told it is", () => {
  it("says Claude for a Claude agent's session only", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "den-3168-"));
    try {
      for (const [id, runtime] of [
        ["one", "den-claude"],
        ["two", "den-gemini"],
      ])
        writeRecord(dir, {
          id,
          runtime,
          session: { backend: "den-pty", id: `s-${id}` },
        } as AgentRecord);
      const told = ["s-one", "s-two", "s-shell"].map((id) =>
        claudePane(id, () => dir),
      );
      expect(told).toEqual([{ claude: true }, {}, {}]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
