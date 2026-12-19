import { afterEach, describe, expect, it, jest } from "@jest/globals";
import {
  KEEP_BYTES,
  KEEP_MS,
  paneKeys,
  unsentKeys,
} from "../../../src/ui/server/public/pane-keys.js";

function screen(text = "ready> ") {
  const cell = (ch: string) => ({
    getChars: () => ch,
    getFgColorMode: () => 0,
    getFgColor: () => 0,
    getBgColorMode: () => 0,
    getBgColor: () => 0,
    isInverse: () => selected.inverse,
    isBold: () => 0,
    isDim: () => 0,
    isUnderline: () => 0,
  });
  const selected = { inverse: 0 };
  const term = {
    text,
    selected,
    cols: 20,
    rows: 1,
    buffer: {
      active: {
        type: "normal",
        baseY: 0,
        cursorX: 0,
        cursorY: 0,
        getLine: () => ({ getCell: (x: number) => cell(term.text[x] ?? "") }),
      },
    },
    write: (_: string, done: () => void) => done(),
  };
  return term;
}

let panes = 0;
function pane() {
  const term = screen();
  const sent: string[] = [];
  const keys = paneKeys({
    term: () => term,
    send: (t: string) => sent.push(t),
  });
  const name = `agent-${++panes}`;
  keys.session({ id: "s1", name });
  const unsent = () =>
    unsentKeys(name).map((e: { reason: string; text: string }) => [
      e.reason,
      e.text,
    ]);
  return { term, sent, keys, name, unsent };
}

afterEach(() => {
  jest.useRealTimers();
});

describe("keys kept while a pane reconnects", () => {
  it("go out once, as one piece, to the same screen", () => {
    const { keys, sent } = pane();
    expect(keys.keep("a", false)).toBe(true);
    expect(keys.keep("\r", true)).toBe(true);
    keys.session({ id: "s1" });
    keys.caughtUp();
    keys.caughtUp();
    expect(sent).toEqual(["a\r"]);
    expect(keys.keep("b", true)).toBe(false);
  });

  it("are set aside when only a highlight moved", () => {
    const { keys, sent, term, unsent } = pane();
    keys.keep("\r", false);
    term.selected.inverse = 1;
    keys.caughtUp();
    expect(sent).toEqual([]);
    expect(unsent()).toEqual([["screen", "\r"]]);
  });

  it("are compared with the screen as it was when the connection dropped", () => {
    const { keys, sent, term } = pane();
    keys.caughtUp();
    keys.down();
    term.rows = 2;
    keys.keep("y", false);
    term.rows = 1;
    keys.caughtUp();
    expect(sent).toEqual(["y"]);
  });

  it("are set aside with the reason for another session and for an ended one", () => {
    for (const [next, reason] of [
      [{ id: "s2" }, "restarted"],
      [{ id: "s1", exited: true }, "stopped"],
    ] as const) {
      const { keys, sent, name, unsent } = pane();
      keys.keep("y", false);
      keys.session({ ...next, name });
      keys.caughtUp();
      expect(sent).toEqual([]);
      expect(unsent()).toEqual([[reason, "y"]]);
    }
  });

  it("are never sent in part past the size limit", () => {
    const { keys, sent, unsent } = pane();
    keys.keep("a", false);
    keys.keep("b".repeat(KEEP_BYTES), false);
    keys.keep("c", false);
    keys.caughtUp();
    expect(sent).toEqual([]);
    expect(unsent()).toEqual([["size", `a${"b".repeat(KEEP_BYTES - 1)}`]]);
  });

  it("are not sent after the time limit", () => {
    jest.useFakeTimers();
    const { keys, sent, unsent } = pane();
    keys.keep("y", false);
    jest.advanceTimersByTime(KEEP_MS);
    keys.caughtUp();
    expect(sent).toEqual([]);
    expect(unsent()).toEqual([["time", "y"]]);
  });

  it("are never sent once the pane is closed", () => {
    const { keys, sent, unsent } = pane();
    keys.keep("y", false);
    keys.drop();
    keys.caughtUp();
    expect(sent).toEqual([]);
    expect(unsent()).toEqual([["closed", "y"]]);
    expect(keys.keep("n", false)).toBe(false);
  });

  it("do not include the terminal's own reports", () => {
    const { keys } = pane();
    for (const report of ["\x1b[I", "\x1b[O", "\x1b[3;7R", "\x1b[?1;2c"])
      expect(keys.keep(report, false)).toBe(false);
    for (const key of ["\x1b", "\x1b[A", "\x1bOA", "\x03"])
      expect(keys.keep(key, false)).toBe(true);
  });

  it("are not kept before the pane has a session", () => {
    const term = screen();
    const keys = paneKeys({ term: () => term, send: () => {} });
    expect(keys.keep("a", false)).toBe(false);
  });

  it("hears the session, the replay's end, an exit and a drop from the pane", () => {
    const term = screen();
    const sent: string[] = [];
    const keys = paneKeys({
      term: () => term,
      send: (t: string) => sent.push(t),
    });
    const heard: string[] = [];
    const pane = keys.watch({
      onText: (m: { type: string }) => heard.push(m.type),
      onClose: () => heard.push("closed"),
    });
    pane.onText({ type: "session", id: "s1", name: "watched" });
    pane.onText({ type: "caught-up" });
    pane.onClose({ refused: false });
    keys.keep("a", false);
    pane.onText({ type: "exit" });
    pane.onText({ type: "caught-up" });
    expect(heard).toEqual([
      "session",
      "caught-up",
      "closed",
      "exit",
      "caught-up",
    ]);
    expect(sent).toEqual([]);
    expect(
      unsentKeys("watched").map((e: { reason: string }) => e.reason),
    ).toEqual(["stopped"]);
  });
});
