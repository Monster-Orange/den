import { describe, expect, it } from "@jest/globals";
import { inputLineWords } from "../../../src/shared/agents/trust-prompt.js";
import { getRuntime } from "../../../src/shared/agents/runtimes.js";

const rt = getRuntime("den-claude");
const RULE = `\x1b[38;5;244m${"─".repeat(60)}\x1b[39m`;
const MARK = "\x1b[38;5;246m❯ \x1b[39m";
const screen = (line: string, rule = RULE) =>
  `\x1b[2J\x1b[H⏺ done\r\n${rule}\r\n${line}\r\n${rule}\r\n  \x1b[38;5;246m? for shortcuts\x1b[39m`;
const dimWords = (t: string) =>
  t
    .split(" ")
    .map((w) => `\x1b[2m${w}\x1b[0m`)
    .join(" ");

describe("which cells on the input line are words (issue 2849), with the colour codes real screens use", () => {
  it("an empty box is empty", () => {
    expect(inputLineWords(screen(MARK), rt, true)).toBe("");
  });
  it("a hint drawn dim, one word at a time with resets, is not words", () => {
    const s = screen(MARK + dimWords('Try "how does <thing> work?"'));
    expect([inputLineWords(s, rt, true), inputLineWords(s, rt, false)]).toEqual(
      ["", 'Try"howdoes<thing>work?"'],
    );
  });
  it("a suggested next message drawn dim is not words", () => {
    const s = screen(MARK + "\x1b[2msuggested next step\x1b[0m");
    expect(inputLineWords(s, rt, true)).toBe("");
  });
  it("a hint with a closing > in it keeps the prompt mark found", () => {
    const s = screen(MARK + dimWords("open <a> then <b>"));
    expect(inputLineWords(s, rt, true)).toBe("");
  });
  it("words in the person's text colour are words", () => {
    const s = screen(MARK + "\x1b[38;5;231msome made up words\x1b[39m");
    expect(inputLineWords(s, rt, true)).toBe("somemadeupwords");
  });
  it("words in a grey colour are still words: only the faint attribute makes hint text", () => {
    for (const grey of ["38;5;244", "38;5;246", "90"]) {
      const s = screen(MARK + `\x1b[${grey}msome made up words\x1b[39m`);
      expect(inputLineWords(s, rt, true)).toBe("somemadeupwords");
    }
  });
  it("words after a dim hint's reset are words", () => {
    const s = screen(MARK + "\x1b[2mhint\x1b[0m typed after");
    expect(inputLineWords(s, rt, true)).toBe("typedafter");
  });
  it("dim box lines do not hide the prompt", () => {
    const dimRule = `\x1b[2m${"─".repeat(60)}\x1b[22m`;
    expect(inputLineWords(screen(MARK, dimRule), rt, true)).toBe("");
    expect(
      inputLineWords(screen(MARK + "made up words", dimRule), rt, true),
    ).toBe("madeupwords");
  });
  it("the old undimmed Try hint in a box is not words", () => {
    const box =
      '\x1b[2J\x1b[H╭────────────╮\r\n│ > Try "fix a thing"  │\r\n╰────────────╯';
    expect(inputLineWords(box, rt, true)).toBe("");
  });
  it("words in a true colour or a 256 colour are words: the colour's own number 2 is not the faint code", () => {
    for (const colour of ["\x1b[38;2;2;120;200m", "\x1b[38;5;2m"]) {
      const s = screen(MARK + colour + "half typed" + "\x1b[0m");
      expect(inputLineWords(s, rt, true)).toBe("halftyped");
    }
  });
  it("a prompt mark drawn dim is still found, so words after it are words", () => {
    const s = screen("\x1b[2m❯ \x1b[0mhalf typed");
    expect(inputLineWords(s, rt, true)).toBe("halftyped");
  });
  it("a colon-form colour followed by the faint code still makes hint text (issue 3085)", () => {
    for (const colour of ["\x1b[38:2:255:0:0;2m", "\x1b[38:5:244;2m", "\x1b[48:2::10:20:30;2m"]) {
      const s = screen(MARK + colour + "Try something" + "\x1b[0m");
      expect(inputLineWords(s, rt, true)).toBe("");
    }
  });
  it("a colon-form colour alone, or with a colon-form 2 inside it, is not faint (issue 3085)", () => {
    for (const colour of ["\x1b[38:2:2:2:2m", "\x1b[38:5:2m"]) {
      const s = screen(MARK + colour + "half typed" + "\x1b[0m");
      expect(inputLineWords(s, rt, true)).toBe("halftyped");
    }
  });
});
