import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "@jest/globals";
import { sendFirstInstruction } from "../../../src/agents/input-cli.js";
import { typingCheck } from "../../../src/shared/agents/trust-prompt.js";
import { getRuntime } from "../../../src/shared/agents/runtimes.js";

const RULE = "\u2500".repeat(60);
const drawn = (screen: string) => `\x1b[2J\x1b[H${screen}`;
const boxed = (line: string, below = "  ? for shortcuts", top = RULE) =>
  `done\r\n${top}\r\n${line}\r\n${RULE}\r\n${below}`;
const claude = () => getRuntime("den-claude");

const QUESTIONS: [string, string][] = [
  ["mark_moved_down", "Stay\r\n\u276f Leave"],
  ["delete_it", "Delete it?\r\n\u276f Yes, delete"],
  ["yes_no_one_line", "\u276f Yes   No"],
  ["y_n_then_mark", "Delete everything? [y/N]\r\n> "],
  ["old_box_then_y_n", boxed("> ", "Delete everything? [y/N]")],
  ["old_box_then_password", boxed("> ", "Password:")],
  ["y_n_under_the_box", `${boxed("> ")}\r\nOverwrite? (y/n)`],
];

async function typedInto(
  screen: string,
  lenient: boolean,
  afterWrite = screen,
): Promise<string[]> {
  const dir = mkdtempSync(path.join(tmpdir(), "den-3182-"));
  const written: string[] = [];
  const client = {
    list: async () => [{ ref: { id: "s1" }, exited: false }],
    scrollback: async () =>
      Buffer.from(written.length ? afterWrite : screen, "utf-8"),
    write: (_id: string, b: Buffer) => written.push(b.toString("utf-8")),
    close: () => undefined,
  };
  try {
    await sendFirstInstruction(
      {
        connectExisting: async () => client,
        stateDir: () => dir,
      } as unknown as Parameters<typeof sendFirstInstruction>[0],
      "s1",
      "den-claude",
      "hello agent",
      { quietMs: 5, maxMs: 40, lenient },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return written;
}

describe("issue 3182: a question on screen is not the input prompt", () => {
  it.each(QUESTIONS)("%s is not a prompt", (_name, screen) => {
    expect(typingCheck(drawn(screen), claude())).not.toBe("ok");
  });

  it.each(QUESTIONS)(
    "%s is never typed at, even by the fallback for a missed prompt",
    async (_name, screen) => {
      expect(await typedInto(drawn(screen), false)).toEqual([]);
      expect(await typedInto(drawn(screen), true)).toEqual([]);
    },
  );

  it.each(["codex", "gemini", "grok"])(
    "a yes/no or password question holds the message for %s too",
    (name) => {
      for (const screen of [
        "Delete everything? [y/N]\r\n> ",
        "sudo\r\nPassword:",
      ])
        expect(typingCheck(drawn(screen), getRuntime(name))).not.toBe("ok");
    },
  );
});

describe("issue 3182: the real prompt is still recognised", () => {
  const capture = (name: string) =>
    readFileSync(
      `tests/fixtures/claude-code-screens/${name}.raw`,
      "utf8",
    ).replace(/\r?\n/g, "\r\n");

  it.each([
    "2-input-prompt",
    "2b-input-prompt-after-turn",
    "4-after-no",
    "5-input-prompt-named",
  ])("captured Claude screen %s", (name) => {
    expect(typingCheck(capture(name), claude())).toBe("ok");
  });

  it.each([
    "1-trust",
    "1b-trust-yes-selected",
    "3-tool-dialog",
    "3b-tool-dialog-redraw",
  ])("captured Claude dialog %s is still a dialog", (name) => {
    expect(typingCheck(capture(name), claude())).toBe("dialog");
  });

  it.each([
    ["empty", boxed("> ")],
    ["typed_text", boxed("\u276f half a sentence")],
    ["typed_question", boxed("\u276f shall I delete it? (y/n)")],
    [
      "named",
      boxed("> ", "  ? for shortcuts", `${"\u2500".repeat(30)} probe \u2500`),
    ],
    [
      "old_style",
      `\u256d${RULE}\u256e\r\n\u2502 > \u2502\r\n\u2570${RULE}\u256f\r\n  ? for shortcuts`,
    ],
    ["long_footer", boxed("> ", "one\r\ntwo\r\nthree\r\nfour")],
  ])("a drawn box, %s", (_name, screen) => {
    expect(typingCheck(drawn(screen), claude())).toBe("ok");
  });

  it.each(["codex", "gemini", "grok"])(
    "the built idle screen of %s",
    (name) => {
      const screen = readFileSync(
        `tests/fixtures/agent-screens/${name}/idle-prompt.txt`,
        "utf8",
      ).replace(/\r?\n/g, "\r\n");
      expect(typingCheck(drawn(screen), getRuntime(name))).toBe("ok");
    },
  );
});

describe("issue 3182: a busy agent still takes a message", () => {
  const built = (name: string) =>
    readFileSync(
      `tests/fixtures/agent-screens/${name}/working.txt`,
      "utf8",
    ).replace(/\r?\n/g, "\r\n");

  it.each([
    ["claude", "den-claude"],
    ["codex", "codex"],
  ])("the built busy screen of %s", (dir, runtime) => {
    expect(typingCheck(drawn(built(dir)), getRuntime(runtime))).toBe("ok");
  });

  it("a busy Claude box with its interrupt footer", () => {
    const screen = boxed("> ", "  esc to interrupt");
    expect(typingCheck(drawn(screen), claude())).toBe("ok");
  });
});

describe("issue 3182: a question that appears after the check", () => {
  it.each(QUESTIONS)("%s is never given Enter", async (_name, question) => {
    for (const lenient of [false, true]) {
      const written = await typedInto(
        drawn(boxed("> ")),
        lenient,
        drawn(question),
      );
      expect(written).toEqual(["hello agent"]);
    }
  });
});

describe('issue 3182: ordinary text starting with ">" is still a prompt', () => {
  it.each([
    ["unboxed", "> hello agent"],
    ["unboxed_quote", "> > a quoted line"],
    ["boxed_quote", boxed("> > a quoted line")],
  ])("%s", (_name, screen) => {
    expect(typingCheck(drawn(screen), claude())).toBe("ok");
  });
});
