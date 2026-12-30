import { describe, expect, it } from "@jest/globals";
import { typingCheck } from "../../../src/shared/agents/trust-prompt.js";
import { getRuntime } from "../../../src/shared/agents/runtimes.js";

const RULE = "\u2500".repeat(60);
const box = (line = "\u276f ") =>
  `${RULE}\r\n${line}\r\n${RULE}\r\n  ? for shortcuts\r\n`;
const screen = (said: string, under = box()) =>
  `\x1b[2J\x1b[H\u23fa ${said}\r\n\r\n${under}`;
const check = (s: string) => typingCheck(s, getRuntime("den-claude"));

const QUOTED = [
  ["a cancel hint", "The footer said Esc to cancel."],
  ["a confirm hint", "It said Press Enter to confirm."],
  ["a marked numbered list", "1. first\r\n  \u276f 2. second"],
  [
    "a whole permission question",
    "Do you want to proceed?\r\n  \u276f 1. Yes\r\n    2. No",
  ],
];

describe("issue 2792: dialog words in an answer above the input box", () => {
  it.each(QUOTED)("%s is history, not a dialog", (_name, said) => {
    expect(check(screen(said))).toBe("ok");
  });

  it.each(QUOTED)("%s with no input box is still a dialog", (_name, said) => {
    expect(check(screen(said, ""))).toBe("dialog");
  });

  it("a hint drawn under the input box is still a dialog", () => {
    expect(check(screen("done", `${box()}  Esc to cancel\r\n`))).toBe("dialog");
  });

  it("an unruled input mark does not clear a dialog above it", () => {
    expect(check(screen("Esc to cancel", "\u276f \r\n"))).toBe("dialog");
  });
});
