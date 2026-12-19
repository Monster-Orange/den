import { describe, expect, it } from "@jest/globals";
import { atInputPrompt } from "../../../src/agents/screen-dialog.js";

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
