import { afterEach, describe, expect, it, jest } from "@jest/globals";
import {
  KEEP_BYTES,
  KEEP_MS,
  paneKeys,
  UNSENT_MAX,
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
    send: (t: string) => !!sent.push(t),
  });
  const name = `agent-${++panes}`;
  keys.session({ id: "s1", name, claude: true });
  const unsent = () =>
    unsentKeys(name).map(
      (e: { reason: string; text: string }): [string, string] => [
        e.reason,
        e.text,
      ],
    );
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
    keys.session({ id: "s1", claude: true });
    keys.caughtUp(true);
    keys.caughtUp(true);
    expect(sent).toEqual(["a\r"]);
    expect(keys.keep("b", true)).toBe(false);
  });

  it("are set aside when only a highlight moved", () => {
    const { keys, sent, term, unsent } = pane();
    keys.keep("\r", false);
    term.selected.inverse = 1;
    keys.caughtUp(true);
    expect(sent).toEqual([]);
    expect(unsent()).toEqual([["screen", "\r"]]);
  });

  it("are compared with the screen as it was when the connection dropped", () => {
    const { keys, sent, term } = pane();
    keys.caughtUp(true);
    keys.down();
    term.rows = 2;
    keys.keep("y", false);
    term.rows = 1;
    keys.caughtUp(true);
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
      keys.caughtUp(true);
      expect(sent).toEqual([]);
      expect(unsent()).toEqual([[reason, "y"]]);
    }
  });

  it("are never sent in part past the size limit", () => {
    const { keys, sent, unsent } = pane();
    keys.keep("a", false);
    keys.keep("b".repeat(KEEP_BYTES), false);
    keys.keep("c", false);
    keys.caughtUp(true);
    expect(sent).toEqual([]);
    expect(unsent()).toEqual([["size", `a${"b".repeat(KEEP_BYTES - 1)}`]]);
  });

  it("are not sent after the time limit", () => {
    jest.useFakeTimers();
    const { keys, sent, unsent } = pane();
    keys.keep("y", false);
    jest.advanceTimersByTime(KEEP_MS);
    keys.caughtUp(true);
    expect(sent).toEqual([]);
    expect(unsent()).toEqual([["time", "y"]]);
  });

  it("are never sent once the pane is closed", () => {
    const { keys, sent, unsent } = pane();
    keys.keep("y", false);
    keys.drop();
    keys.caughtUp(true);
    expect(sent).toEqual([]);
    expect(unsent()).toEqual([["closed", "y"]]);
    expect(keys.keep("n", false)).toBe(false);
  });

  const typed = (presses: string[], prompt = true) => {
    const p = pane();
    for (const k of presses) p.keys.keep(k, false);
    p.keys.caughtUp(prompt);
    return p;
  };

  it("send plain text or a paste with one Enter at the end, at a prompt", () => {
    for (const ok of [
      ["h", "i", "\r"],
      ["hello"],
      ["\x1b[200~two words\x1b[201~", "\r"],
    ])
      expect(typed(ok).sent).toEqual([ok.join("")]);
  });

  it("send nothing after a second Enter, an Esc, an arrow or a Ctrl key", () => {
    for (const no of [
      ["y", "\r", "y", "\r"],
      ["\r", "a"],
      ["\x1b", "\r"],
      ["\x1b\r"],
      ["a", "\x1b[A"],
      ["\x03"],
      ["\t"],
      ["\x1b[200~a\rb\x1b[201~"],
    ]) {
      const { sent, unsent } = typed(no);
      expect(sent).toEqual([]);
      expect(unsent()).toEqual([["keys", no.join("")]]);
    }
  });

  it("send nothing where the screen is not a known input prompt", () => {
    const { sent, unsent } = typed(["1"], false);
    expect(sent).toEqual([]);
    expect(unsent()).toEqual([["question", "1"]]);
  });

  it("check the clock when sending, for a timer that slept", () => {
    const now = jest.spyOn(Date, "now");
    now.mockReturnValue(1_000);
    const { keys, sent, unsent } = pane();
    keys.keep("y", false);
    now.mockReturnValue(1_000 + 3 * 3_600_000);
    keys.caughtUp(true);
    now.mockRestore();
    expect(sent).toEqual([]);
    expect(unsent()).toEqual([["time", "y"]]);
  });

  it("file keys as unsent when the socket closed before the server had them", () => {
    const { keys, sent, unsent } = typed(["y"]);
    keys.down();
    keys.caughtUp(true);
    expect(sent).toEqual(["y"]);
    expect(unsent()).toEqual([["unknown", "y"]]);
  });

  it("forget them once the server says it has them", () => {
    const { keys, unsent } = typed(["y"]);
    keys.synced();
    keys.down();
    expect(unsent()).toEqual([]);
  });

  it("set aside a key typed on a half-replayed screen after two drops", () => {
    const { keys, sent, term, unsent } = pane();
    keys.caughtUp(true);
    keys.down();
    keys.opened();
    term.text = "other? ";
    keys.down();
    keys.keep("y", false);
    term.text = "ready> ";
    keys.caughtUp(true);
    expect(sent).toEqual([]);
    expect(unsent()).toEqual([["screen", "y"]]);
  });

  it("hold a key typed while the replay is still arriving", () => {
    const { keys } = pane();
    keys.caughtUp(true);
    keys.down();
    keys.opened();
    expect(keys.keep("y", true)).toBe(true);
  });

  it("send a key typed on a connected pane whose screen the replay ends with, prompt or not", () => {
    const { keys, sent } = pane();
    keys.caughtUp(true);
    keys.down();
    keys.opened();
    keys.keep("\x1b[A", true);
    keys.caughtUp(false);
    expect(sent).toEqual(["\x1b[A"]);
  });

  const beforeRedraw = (final: string, prompt: boolean) => {
    const p = pane();
    p.keys.caughtUp(true);
    p.keys.down();
    p.keys.opened();
    p.term.text = "";
    p.keys.keep("y", true);
    p.term.text = final;
    p.keys.caughtUp(prompt);
    return p;
  };

  it("treat a key typed before the redraw as a kept one when the old screen comes back", () => {
    expect(beforeRedraw("ready> ", true).sent).toEqual(["y"]);
    const asked = beforeRedraw("ready> ", false);
    expect(asked.sent).toEqual([]);
    expect(asked.unsent()).toEqual([["question", "y"]]);
    const moved = beforeRedraw("other? ", true);
    expect(moved.sent).toEqual([]);
    expect(moved.unsent()).toEqual([["screen", "y"]]);
  });

  it("never hold what a pane that is not Claude types after reconnecting", () => {
    const p = pane();
    p.keys.session({ id: "s1", name: p.name });
    p.keys.caughtUp(true);
    p.keys.down();
    p.keys.opened();
    p.term.text = "";
    const typed = ["e", "c", "h", "o", " ", "x".repeat(KEEP_BYTES + 1), "\r"];
    const through = typed.filter((d) => !p.keys.keep(d, true));
    p.keys.caughtUp(false);
    expect(through).toEqual(typed);
    expect(p.sent).toEqual([]);
    expect(p.unsent()).toEqual([]);
  });

  it("keep such a pane's later keys with the ones typed while it was down", () => {
    const p = pane();
    p.keys.session({ id: "s1", name: p.name });
    p.keys.caughtUp(true);
    p.keys.down();
    expect(p.keys.keep("echo ", false)).toBe(true);
    p.keys.opened();
    expect(p.keys.keep("x\r", true)).toBe(true);
    p.keys.caughtUp(false);
    expect(p.sent).toEqual([]);
    expect(p.unsent()).toEqual([["question", "echo x\r"]]);
  });

  it("hold a gap key to the kept keys' rules once the connection drops again", () => {
    const p = pane();
    p.keys.caughtUp(true);
    p.keys.down();
    p.keys.opened();
    expect(p.keys.keep("y", true)).toBe(true);
    expect(p.keys.keep("\r", true)).toBe(true);
    p.keys.down();
    p.keys.opened();
    p.keys.caughtUp(false);
    expect(p.sent).toEqual([]);
    expect(p.unsent()).toEqual([["question", "y\r"]]);
  });

  it("never let a key typed during the replay overtake the held ones, nor go without them", () => {
    for (const same of [true, false]) {
      const { keys, sent, term, unsent } = pane();
      keys.caughtUp(true);
      keys.down();
      keys.keep("ab", false);
      keys.opened();
      expect(keys.keep("c", true)).toBe(true);
      if (!same) term.text = "other? ";
      keys.caughtUp(true);
      expect(sent).toEqual(same ? ["abc"] : []);
      expect(unsent()).toEqual(same ? [] : [["screen", "abc"]]);
    }
  });

  it("send nothing typed during the replay when the pane came back as another session", () => {
    const { keys, sent, name, unsent } = pane();
    keys.caughtUp(true);
    keys.down();
    keys.opened();
    keys.session({ id: "s2", name, claude: true });
    keys.keep("y", true);
    keys.caughtUp(true);
    expect(sent).toEqual([]);
    expect(unsent()).toEqual([["restarted", "y"]]);
  });

  it("keep only the last few unsent entries of an agent", () => {
    const { keys, unsent } = pane();
    for (let i = 0; i < UNSENT_MAX + 3; i++) {
      keys.keep(String(i), false);
      keys.caughtUp(false);
    }
    expect(unsent().map((entry: string[]) => entry[1])).toEqual(
      Array.from({ length: UNSENT_MAX }, (_, i) => String(i + 3)),
    );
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
    const keys = paneKeys({ term: () => term, send: () => true });
    expect(keys.keep("a", false)).toBe(false);
  });

  it("hears the session, the replay's end, an exit and a drop from the pane", () => {
    const term = screen();
    const sent: string[] = [];
    const keys = paneKeys({
      term: () => term,
      send: (t: string) => !!sent.push(t),
    });
    const heard: string[] = [];
    const pane = keys.watch({
      onText: (m: { type: string }) => heard.push(m.type),
      onClose: () => heard.push("closed"),
    });
    pane.onText({ type: "session", id: "s1", name: "watched" });
    pane.onText({ type: "caught-up", prompt: true });
    pane.onClose({ refused: false });
    keys.keep("a", false);
    pane.onText({ type: "exit" });
    pane.onText({ type: "caught-up", prompt: true });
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
