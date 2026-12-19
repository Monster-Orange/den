import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "@jest/globals";
import { sendFirstInstruction } from "../../../src/agents/input-cli.js";
import { typingCheck } from "../../../src/shared/agents/trust-prompt.js";
import { getRuntime } from "../../../src/shared/agents/runtimes.js";

const RULE = "\u2500".repeat(60);
const TEXT = "hello agent";
const drawn = (screen: string) => `\x1b[2J\x1b[H${screen}`;
const boxed = (line: string, answer = "done") =>
  `${answer}\r\n${RULE}\r\n${line}\r\n${RULE}\r\n  ? for shortcuts`;
const claude = () => getRuntime("den-claude");
const codex = (name: string) =>
  readFileSync(`tests/fixtures/codex-screens/${name}.raw`, "utf8");

function pane(
  runtime: string,
  screen: (reads: number) => string,
  onWrite: (key: string) => void = () => undefined,
) {
  const dir = mkdtempSync(path.join(tmpdir(), "den-3210-"));
  const written: string[] = [];
  const state = { reads: 0, readsAtEnter: 0 };
  const client = {
    list: async () => [{ ref: { id: "s3210" }, exited: false }],
    scrollback: async () => {
      state.reads++;
      return Buffer.from(screen(state.reads), "utf-8");
    },
    write: (_id: string, b: Buffer) => {
      const k = b.toString("utf-8");
      if (k === "\r") state.readsAtEnter ||= state.reads;
      written.push(k);
      onWrite(k);
    },
    close: () => undefined,
  };
  const send = (text: string) =>
    sendFirstInstruction(
      {
        connectExisting: async () => client,
        stateDir: () => dir,
      } as unknown as Parameters<typeof sendFirstInstruction>[0],
      "s3210",
      runtime,
      text,
      { quietMs: 5, maxMs: 40 },
    );
  const done = () => rmSync(dir, { recursive: true, force: true });
  return { written, state, send, done };
}

describe("issue 3210: captured Codex screens", () => {
  it("the captured idle screen is a prompt and takes a message", async () => {
    const screen = codex("2-input-prompt");
    expect(typingCheck(screen, getRuntime("codex"))).toBe("ok");
    let typed = "";
    const p = pane(
      "codex",
      () => (typed ? `${screen}\x1b[20;3H${typed}` : screen),
      (k) => (typed = k === "\r" ? "" : typed + k),
    );
    try {
      await p.send(TEXT);
      expect(p.written).toContain("\r");
    } finally {
      p.done();
    }
  });

  it("the captured trust question is a dialog and gets nothing", async () => {
    const screen = codex("1-trust");
    expect(typingCheck(screen, getRuntime("codex"))).toBe("dialog");
    const p = pane("codex", () => screen);
    try {
      expect(await p.send(TEXT)).toBe(false);
      expect(p.written).toEqual([]);
    } finally {
      p.done();
    }
  });
});

describe("issue 3210: Den's own box wins over a menu quoted above it", () => {
  it("a two-line message is still a prompt", () => {
    const answer = "The menu is:\r\n    Stay\r\n  \u276f Leave";
    const own = "first line\nsecond line?";
    const screen = boxed("\u276f first line\r\n  second line?", answer);
    expect(typingCheck(drawn(screen), claude(), own)).toBe("ok");
  });
});

describe("issue 3210: a menu with many lines of help under it", () => {
  it.each(["codex", "gemini", "grok"])("%s holds the message", (name) => {
    const help = Array.from({ length: 8 }, (_, i) => `hint ${i}`);
    const screen = ["( ) Stay", "(\u25cf) Leave", ...help].join("\r\n");
    expect(typingCheck(drawn(screen), getRuntime(name))).toBe("dialog");
  });
});

describe("issue 3210: a held Enter is never counted as sent", () => {
  const MENU = "\r\n  Stay\r\n\u276f Leave";

  function claudePane(menuFromRead = 0) {
    const box = { text: "", menuFromRead };
    const p = pane(
      "den-claude",
      (reads) => {
        const menu = box.menuFromRead && reads >= box.menuFromRead ? MENU : "";
        return drawn(`${boxed(`> ${box.text}`)}${menu}`);
      },
      (k) => (box.text = k === "\r" || k === "\x15" ? "" : box.text + k),
    );
    return { ...p, box };
  }

  it("once the menu goes, the same message gets its Enter", async () => {
    const plain = claudePane();
    await plain.send(TEXT);
    plain.done();
    const p = claudePane(plain.state.readsAtEnter);
    try {
      expect(await p.send(TEXT)).toBe(false);
      expect(p.written).toEqual([TEXT]);
      p.box.menuFromRead = 0;
      p.written.length = 0;
      expect(await p.send(TEXT)).toBe(true);
      expect(p.written).toEqual(["\r"]);
    } finally {
      p.done();
    }
  }, 60_000);
});

describe("issue 3210: Gemini's YOLO and shell input marks", () => {
  const answer = [
    "  ( ) Write the tests",
    "  (x) Read the code",
    ...Array.from({ length: 6 }, (_, i) => `  detail ${i}`),
  ].join("\r\n");

  it.each(["*", "!"])("a %s box ends the answer above it", (mark) => {
    const screen = boxed(`${mark}  Type your message`, answer);
    expect(typingCheck(drawn(screen), getRuntime("gemini"))).toBe("ok");
  });

  it.each(["*", "!"])("a %s line outside a box does not", (mark) => {
    const screen = `( ) Stay\r\n(x) Leave\r\n${mark}  a bullet`;
    expect(typingCheck(drawn(screen), getRuntime("gemini"))).toBe("dialog");
  });
});

describe("issue 3210: Gemini's other input boxes", () => {
  const answer = [
    "  ( ) Write the tests",
    "  (x) Read the code",
    ...Array.from({ length: 6 }, (_, i) => `  detail ${i}`),
  ].join("\r\n");
  const gemini = (line: string, top: string, own = "") =>
    typingCheck(
      drawn(`${answer}\r\n${top}\r\n${line}\r\n  ~/repo  YOLO`),
      getRuntime("gemini"),
      own,
    );

  it.each(["\u2584", "\u2580"])("a half-line edge %s is an edge", (edge) => {
    for (const mark of ["*", "!"])
      expect(gemini(`${mark}   hello`, edge.repeat(60))).toBe("ok");
  });

  it.each(["message", "shell command"])(
    "with no edge, the placeholder marks the box (%s)",
    (kind) => {
      for (const mark of ["*", "!"])
        expect(gemini(`${mark}   Type your ${kind}`, "")).toBe("ok");
    },
  );

  it("with no edge, Den's own typed text marks the box", () => {
    expect(gemini(`*   ${TEXT}`, "", TEXT)).toBe("ok");
  });
});
