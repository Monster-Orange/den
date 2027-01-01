import { afterEach, describe, expect, it } from "@jest/globals";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AgentsResolved } from "../../../src/agents/deps-cli.js";
import { sendFirstInstruction } from "../../../src/agents/input-cli.js";
import { getRuntime } from "../../../src/shared/agents/runtimes.js";
import {
  inputLineBlank,
  screenText,
  typedCheck,
  typingCheck,
} from "../../../src/shared/agents/trust-prompt.js";

const ROWS = 40;
const E = "\x1b";
const RULE = "─".repeat(60);
const TEXT =
  "Run the check `node slow-check.mjs 60` in the shell and wait for it.\n  section8-busy=60";
const rt = getRuntime("den-claude")!;

const lines = (from: string, n: number) =>
  Array.from({ length: n }, (_, i) => `${from}-line-${i}`).join("\r\n");
const box = (words: string) => `${RULE}\r\n❯ ${words}\r\n${RULE}\r\n`;
const eraseAll = `${E}[H` + `${E}[2K${E}[1B`.repeat(ROWS) + `${E}[H`;

const history = `${lines("history", 6000)}\r\n`;
const oldFrame = `${lines("old", 57)}\r\n${box("")}  ⏸ manual mode on`;
const redrawn =
  eraseAll + `${lines("new", 30)}\r\n${box("")}  ⏸ manual mode on`;
const boxIsBelowUs = `${E}[2A\r${E}(B`;
const EMPTY = history + oldFrame + redrawn + boxIsBelowUs;
const typing = (under: string) =>
  `${E}[3G${TEXT.replace("\n", "\r\n")}${E}[K\r\n${RULE}\r\n  ⏸ manual mode on${under}`;
const TYPED = EMPTY + typing("");
const ASKED =
  EMPTY + typing("\r\nDo you want to proceed?\r\n❯ 1. Yes\r\n  2. No");

const tail = (s: string, kb: number) =>
  Buffer.from(s, "utf-8")
    .subarray(-kb * 1024)
    .toString("utf-8");
const SIZES = [256, 64, 32, 16];

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

async function send(after: string) {
  const state = fs.mkdtempSync(path.join(os.tmpdir(), "oldframe-"));
  dirs.push(state);
  let screen = EMPTY;
  const written: string[] = [];
  const client = {
    list: async () => [{ ref: { id: "s1" }, exited: false }],
    scrollback: async (_id: string, n: number) =>
      Buffer.from(screen, "utf-8").subarray(-n),
    write: (_id: string, b: Buffer) => {
      written.push(b.toString("utf-8"));
      screen = written.at(-1) === "\r" ? EMPTY : after;
    },
    close: () => undefined,
  };
  const d = {
    stateDir: () => state,
    connectExisting: async () => client,
  } as unknown as AgentsResolved;
  const sent = await sendFirstInstruction(d, "s1", "den-claude", TEXT, {
    quietMs: 50,
    maxMs: 1000,
  });
  return { sent, enters: written.filter((w) => w === "\r").length };
}

const frame = (rows: number, from: string, filled: number) =>
  `${E}[H` +
  `${E}[2K${E}[1B`.repeat(rows) +
  `${E}[H` +
  `${lines(from, filled)}\r\n${box("")}  ⏸ manual mode on`;

describe.each([
  ["40 rows", [40, 40]],
  ["a taller terminal of 90 rows", [90, 90]],
  ["a resize from 90 rows to 40", [90, 40]],
  ["a resize from 40 rows to 90", [40, 90]],
])("a recording with %s (issue 2886, case 6)", (_name, [first, then]) => {
  const empty =
    history +
    frame(first!, "old", first! - 4) +
    frame(then!, "new", then! - 10) +
    boxIsBelowUs;

  it.each(SIZES)("reads only the newest frame, %i KB", (kb) => {
    expect(inputLineBlank(tail(empty, kb), rt)).toBe(true);
    expect(typedCheck(tail(empty + typing(""), kb), rt, TEXT, 31)).toBe("ok");
    expect(screenText(tail(empty, kb))).not.toContain("old-line");
  });
});

describe("a frame that scrolls past the terminal's height after the erase", () => {
  const scrolled =
    history +
    frame(ROWS, "old", ROWS - 4) +
    `\r\n${lines("more", 50)}${E}[Htop-mark${E}[K`;

  it.each(SIZES)("keeps to the terminal's own rows, %i KB", (kb) => {
    const rows = screenText(tail(scrolled, kb)).split("\n");
    expect(rows).toHaveLength(ROWS);
    expect(rows[0]).toBe("top-mark");
  });
});

describe("a recording that never says how tall the screen is", () => {
  const asked = `${history}Do you want to proceed?\r\n❯ 1. Yes\r\n  2. No`;

  it.each(SIZES)("still reads an open dialog, %i KB", (kb) => {
    expect(typingCheck(tail(asked, kb), rt)).toBe("dialog");
  });
});

describe("an older, taller frame under the input box (issue 2886, case 6)", () => {
  it.each(SIZES)("reads an empty box in the last %i KB", (kb) => {
    expect(typingCheck(tail(EMPTY, kb), rt)).toBe("ok");
    expect(inputLineBlank(tail(EMPTY, kb), rt)).toBe(true);
  });

  it.each(SIZES)("sees the typed words at the end of the last %i KB", (kb) => {
    expect(typingCheck(tail(TYPED, kb), rt, TEXT)).toBe("ok");
    expect(typedCheck(tail(TYPED, kb), rt, TEXT, 31)).toBe("ok");
  });

  it("presses Enter once the words are in the box", async () => {
    expect(await send(TYPED)).toEqual({ sent: true, enters: 1 });
  });

  it.each(SIZES)("still reads a dialog open under the box, %i KB", (kb) => {
    expect(typedCheck(tail(ASKED, kb), rt, TEXT, 31)).toBe("dialog");
  });

  it("presses no Enter while that dialog is open", async () => {
    expect(await send(ASKED)).toEqual({ sent: false, enters: 0 });
  });
});

describe("the screen saved from the real agent (issue 2886, case 6)", () => {
  const real = fs.readFileSync(
    "tests/fixtures/claude-code-screens/6-old-frame-under-box.raw",
  );
  const words =
    "Run the check `node slow-check.mjs 60` in the shell, in the foreground, and wait for it to finish. It is in your working folder: run exactly that command and nothing else. Then say done.\n  section8-busy=60";
  const typedAt = real.indexOf(words.slice(0, 38), real.length - 2000);
  const before = real.subarray(0, typedAt).toString("utf-8");
  const after = real.toString("utf-8");

  it("reads an empty box before the typing", () => {
    expect(typingCheck(before, rt)).toBe("ok");
    expect(inputLineBlank(before, rt)).toBe(true);
  });

  it("sees the typed words at the end of the box", () => {
    expect(typedCheck(after, rt, words, 31)).toBe("ok");
  });
});
