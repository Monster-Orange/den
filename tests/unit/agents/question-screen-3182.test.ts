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
  ["mark_on_third", "Stay\r\nWait\r\n\u276f Leave"],
  ["menu_inside_rules", `${RULE}\r\n  Stay\r\n\u276f Leave\r\n${RULE}`],
  ["menu_below_old_box", boxed("> ", "Stay\r\n\u276f Leave\r\nWait")],
  ["y_n_question_mark", "Go on (y/n)?\r\n> "],
  ["passphrase_then_mark", "Enter passphrase:\r\n> "],
  ["radio_marks", "Pick one\r\n( ) Stay\r\n(\u25cf) Leave"],
  ["y_n_then_mark", "Delete everything? [y/N]\r\n> "],
  ["old_box_then_y_n", boxed("> ", "Delete everything? [y/N]")],
  ["old_box_then_password", boxed("> ", "Password:")],
  ["y_n_under_the_box", `${boxed("> ")}\r\nOverwrite? (y/n)`],
];

let sessions = 0;
async function typedInto(
  screen: string,
  lenient: boolean,
  afterWrite = screen,
  turnsAfterRead?: { reads: number; into: string },
): Promise<string[]> {
  let reads = 0;
  const id = `s${++sessions}`;
  const dir = mkdtempSync(path.join(tmpdir(), "den-3182-"));
  const written: string[] = [];
  const client = {
    list: async () => [{ ref: { id }, exited: false }],
    scrollback: async () => {
      if (turnsAfterRead && ++reads > turnsAfterRead.reads)
        return Buffer.from(turnsAfterRead.into, "utf-8");
      return Buffer.from(written.length ? afterWrite : screen, "utf-8");
    },
    write: (_id: string, b: Buffer) => written.push(b.toString("utf-8")),
    close: () => undefined,
  };
  try {
    await sendFirstInstruction(
      {
        connectExisting: async () => client,
        stateDir: () => dir,
      } as unknown as Parameters<typeof sendFirstInstruction>[0],
      id,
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
      expect(written).toHaveLength(1);
      expect(written[0]).toContain("hello agent");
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

describe("issue 3182: a question that appears just before a write", () => {
  const question = drawn("Delete everything? [y/N]\r\n> ");
  const idle = drawn(boxed("> "));

  async function readsUntil(mark: string, after: string): Promise<number> {
    for (let reads = 1; reads < 40; reads++) {
      const written = await typedInto(idle, false, after, {
        reads,
        into: question,
      });
      if (written.some((w) => w.includes(mark))) return reads;
    }
    throw new Error("never written");
  }

  it("the last look before the text holds it back", async () => {
    const reads = await readsUntil("hello agent", idle);
    expect(
      await typedInto(idle, false, idle, {
        reads: reads - 1,
        into: question,
      }),
    ).toEqual([]);
  }, 60_000);

  it("the last look before Enter holds Enter back", async () => {
    const echoed = drawn(boxed("> hello agent"));
    const reads = await readsUntil("\r", echoed);
    const written = await typedInto(idle, false, echoed, {
      reads: reads - 1,
      into: question,
    });
    expect(written).toHaveLength(1);
    expect(written).not.toContain("\r");
  }, 60_000);
});

describe("issue 3182: menus of runtimes with no input pattern", () => {
  it.each(["codex", "gemini", "grok"])(
    "the built approval screen of %s",
    (name) => {
      const screen = readFileSync(
        `tests/fixtures/agent-screens/${name}/blocked-approval.txt`,
        "utf8",
      ).replace(/\r?\n/g, "\r\n");
      expect(typingCheck(drawn(screen), getRuntime(name))).toBe("dialog");
    },
  );
});

describe("issue 3182: text that only looks like a question stays typeable", () => {
  it.each([
    ["quoted_above_box", boxed("> ").replace("done", "> Yes, delete\r\n> No")],
    ["answer_asks", boxed("> ").replace("done", "Shall I go on (y/n)?")],
    ["typed_y_n", boxed("> answer [y/N]")],
  ])("%s", (_name, screen) => {
    expect(typingCheck(drawn(screen), claude())).toBe("ok");
  });
});

describe("issue 3182: the fallback for a missed prompt refuses any mark", () => {
  it.each([
    ["menu_under_a_rule", `${RULE}\r\n\u276f Yes\r\n  No\r\n${RULE}`],
    ["two_line_draft", `${RULE}\r\n> half a thought\r\n  and more\r\n${RULE}`],
  ])("%s stays held", async (_name, screen) => {
    expect(await typedInto(drawn(screen), true)).toEqual([]);
  });

  it("still types at a screen with no mark at all", async () => {
    const written = await typedInto(drawn("some other screen"), true);
    expect(written[0]).toContain("hello agent");
  });
});

const TERMINAL_QUESTIONS: [string, string][] = [
  [
    "ssh_hostkey",
    "Are you sure you want to continue connecting (yes/no/[fingerprint])? ",
  ],
  ["ssh_password", "ward@host's password: "],
  ["git_user", "Username for 'https://github.com': "],
  ["pin", "Enter PIN for authenticator: "],
  ["yes_no", "Delete it? (yes/no) "],
  ["apply_hunk", "Apply this hunk [y,n,q,a,d,e,?]? "],
];

describe("issue 3182: terminal questions are never typed into", () => {
  it.each(
    TERMINAL_QUESTIONS.flatMap(([name, line]): [string, string][] => [
      [name, line],
      [`${name}_under_box`, boxed("> ", line)],
    ]),
  )("%s", async (_name, screen) => {
    expect(typingCheck(drawn(screen), claude())).toBe("dialog");
    expect(await typedInto(drawn(screen), false)).toEqual([]);
    expect(await typedInto(drawn(screen), true)).toEqual([]);
  });
});

describe("issue 3182: the last looks pass only on the input prompt", () => {
  const idle = drawn(boxed("> "));
  const question = drawn("Delete everything? [y/N]\r\n> ");

  async function readsUntil(mark: string, after: string): Promise<number> {
    for (let reads = 1; reads < 40; reads++) {
      const written = await typedInto(idle, false, after, {
        reads,
        into: question,
      });
      if (written.some((w) => w.includes(mark))) return reads;
    }
    throw new Error("never written");
  }

  it.each([
    ["menu_under_a_rule", `${RULE}\r\n\u276f Yes\r\n  No\r\n${RULE}`],
    ["two_line_draft", `${RULE}\r\n> half a thought\r\n  and more\r\n${RULE}`],
  ])(
    "%s gets neither the text nor Enter",
    async (_name, screen) => {
      const late = drawn(screen);
      const before = await readsUntil("hello agent", idle);
      expect(
        await typedInto(idle, false, idle, { reads: before - 1, into: late }),
      ).toEqual([]);
      const echoed = drawn(boxed("> hello agent"));
      const enter = await readsUntil("\r", echoed);
      const written = await typedInto(idle, false, echoed, {
        reads: enter - 1,
        into: late,
      });
      expect(written).not.toContain("\r");
    },
    60_000,
  );
});

describe("issue 3182: a list in an answer does not hold an idle agent", () => {
  it.each(["codex", "gemini", "grok"])("%s", (name) => {
    const screen = readFileSync(
      `tests/fixtures/agent-screens/${name}/idle-prompt.txt`,
      "utf8",
    );
    const answer = [
      "\u25cb step one",
      "\u25cf 1. First, read the file",
      "( ) open item",
      "",
    ].join("\n");
    const lines = screen.split("\n");
    const at = lines
      .map((l) => /^[ \t]*(?:[\u2502\u2503|][ \t]*)?[>\u276f\u203a]/u.test(l))
      .lastIndexOf(true);
    const boxTop = /^[ \t]*\u256d/u.test(lines[at - 1] ?? "") ? at - 1 : at;
    lines.splice(boxTop, 0, ...answer.split("\n"));
    expect(typingCheck(drawn(lines.join("\r\n")), getRuntime(name))).toBe("ok");
  });
});

describe("issue 3182: a menu under Den's own typed text gets no Enter", () => {
  const echoed = boxed("> hello agent");
  it.each([
    ["indented_menu", "  Stay\r\n\u276f Leave"],
    ["radio_menu", "( ) Stay\r\n(\u25cf) Leave"],
    ["yes_no", "\u276f Yes   No"],
  ])("%s", async (_name, menu) => {
    const under = drawn(`${echoed}\r\n${menu}`);
    expect(typingCheck(under, claude(), "hello agent")).toBe("dialog");
    for (const lenient of [false, true]) {
      const written = await typedInto(drawn(boxed("> ")), lenient, under);
      expect(written).not.toContain("\r");
    }
  });
});

describe("issue 3182: Den's own lines are never read as a question", () => {
  it.each(["codex", "gemini", "grok"])("%s", (name) => {
    for (const own of [
      "do this:\n\u25cb step one\nthanks",
      "go (y/n)?",
      "plan\n( ) open item",
    ]) {
      const screen = `done\r\n\r\n\u203a ${own.split("\n").join("\r\n  ")}`;
      expect(typingCheck(drawn(screen), getRuntime(name), own)).toBe("ok");
    }
  });
});

describe("issue 3182: text held before Enter is never joined to the next one", () => {
  const MENU = "\r\n  Stay\r\n\u276f Leave";

  function pane(menuFromRead = 0) {
    const dir = mkdtempSync(path.join(tmpdir(), "den-3182-"));
    const id = `s${++sessions}`;
    const p = { box: "", menu: "", reads: 0, readsAtEnter: 0, menuFromRead };
    const sent: string[] = [];
    const client = {
      list: async () => [{ ref: { id }, exited: false }],
      scrollback: async () => {
        if (p.menuFromRead && ++p.reads >= p.menuFromRead) p.menu = MENU;
        else if (!p.menuFromRead) p.reads++;
        return Buffer.from(drawn(`${boxed(`> ${p.box}`)}${p.menu}`), "utf-8");
      },
      write: (_id: string, b: Buffer) => {
        const k = b.toString("utf-8");
        if (k === "\x15") p.box = "";
        else if (k === "\r") {
          p.readsAtEnter ||= p.reads;
          sent.push(p.box);
          p.box = "";
        } else p.box += k;
      },
      close: () => undefined,
    };
    const send = (text: string) =>
      sendFirstInstruction(
        {
          connectExisting: async () => client,
          stateDir: () => dir,
        } as unknown as Parameters<typeof sendFirstInstruction>[0],
        id,
        "den-claude",
        text,
        { quietMs: 5, maxMs: 40 },
      );
    const done = () => rmSync(dir, { recursive: true, force: true });
    return { p, sent, send, done };
  }

  it("a menu at the last look: the next message replaces the held text", async () => {
    const plain = pane();
    await plain.send("first message");
    plain.done();
    const t = pane(plain.p.readsAtEnter);
    try {
      expect(await t.send("first message")).toBe(false);
      expect(t.sent).toEqual([]);
      t.p.menu = "";
      t.p.menuFromRead = 0;
      expect(await t.send("second message")).toBe(true);
      expect(t.sent).toEqual(["second message"]);
    } finally {
      t.done();
    }
  }, 60_000);

  it("a menu right after the text: nothing is added while it stays", async () => {
    const t = pane();
    t.p.menu = MENU;
    t.p.box = "first message";
    try {
      expect(await t.send("second message")).toBe(false);
      expect(t.p.box).toBe("first message");
      t.p.menu = "";
      t.p.box = "";
      expect(await t.send("second message")).toBe(true);
      expect(t.sent).toEqual(["second message"]);
    } finally {
      t.done();
    }
  }, 60_000);
});

describe("issue 3182: a question under the box is real, even if Den's text quotes it", () => {
  it("gets no answer from typingCheck", () => {
    const line = "Username for 'https://github.com':";
    const own = `git says\n${line}`;
    const screen = drawn(
      `${boxed("> git says\r\n  Username for 'https://github.com':")}\r\n${line}`,
    );
    expect(typingCheck(screen, claude(), own)).toBe("dialog");
  });
});
