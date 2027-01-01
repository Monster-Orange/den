import { afterEach, describe, expect, it, jest } from "@jest/globals";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AgentsResolved } from "../../../src/agents/deps-cli.js";
import { sendFirstInstruction } from "../../../src/agents/input-cli.js";
import { unsent } from "../../../src/agents/typed-box-cli.js";
import { createOutbox, type OutboxState } from "../../../src/outbox/outbox.js";
import { typingRoute } from "../../../src/outbox/typing-route.js";
import "../../../src/shared/agents/runtimes.js";

jest.setTimeout(120_000);

// eslint-disable-next-line no-control-regex
const PASTE_MARKS = /\x1b\[20[01]~/g;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\x00-\x09\x0b-\x1f]/;

const RULE = "─".repeat(60);
const frame = (above: string, words: string) =>
  `\x1b[?2004h\x1b[2J\x1b[H${above}${RULE}\r\n❯ ${words.replaceAll("\n", "\r\n  ")}\r\n${RULE}\r\n  ⏸ manual mode on`;
const BLOCKED = "UserPromptSubmit operation blocked by hook\r\n\r\n";
const FIRST = "Run the check node slow-check.mjs 60 and then say done";
const NEXT = "Tell me the name of the current branch please";
const PASTED = "[Pasted text #1 +40 lines]";
const LONG = "Read every word of this long note. ".repeat(12).trim();

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

function claude(
  refused: (text: string) => boolean | "ignore",
  person: (enters: number) => string = () => "",
) {
  const state = fs.mkdtempSync(path.join(os.tmpdir(), "refused-"));
  dirs.push(state);
  let above = "";
  let box = "";
  let cleared = 0;
  const shown = (words: string) => (words.length > 200 ? PASTED : words);
  const bodies: string[] = [];
  const taken: string[] = [];
  let enters = 0;
  const client = {
    list: async () => [{ ref: { id: "s1" }, exited: false }],
    scrollback: async (_id: string, n: number) => {
      const words = cleared > 0 ? (cleared--, "") : shown(box);
      return Buffer.from(frame(above, words), "utf-8").subarray(-n);
    },
    write: (_id: string, b: Buffer) => {
      const s = b.toString("utf-8");
      if (s === "\r") {
        enters++;
        const verdict = refused(box);
        if (verdict === "ignore") return;
        if (verdict) {
          above = BLOCKED;
          cleared = 1;
          box += person(enters);
        } else {
          taken.push(box);
          box = "";
        }
      } else if (CONTROL.test(s.replace(PASTE_MARKS, ""))) {
        box = "";
      } else {
        box += s.replace(PASTE_MARKS, "");
        bodies.push(box);
      }
    },
    close: () => undefined,
  };
  const d = {
    stateDir: () => state,
    connectExisting: async () => client,
  } as unknown as AgentsResolved;
  return {
    d,
    bodies,
    taken,
    enters: () => enters,
    box: () => box,
    set: (words: string) => void (box = words),
  };
}

type Agent = ReturnType<typeof claude>;

const send = (a: Agent, text: string, onGaveUp?: () => void) =>
  sendFirstInstruction(a.d, "s1", "den-claude", text, {
    quietMs: 20,
    maxMs: 500,
    ...(onGaveUp ? { onGaveUp } : {}),
  });

describe("Claude puts a refused prompt back in the box (issue 2886)", () => {
  it("presses Enter a few times only, takes its text back and says so", async () => {
    const a = claude((t) => t === FIRST);
    let gaveUp = 0;
    for (let i = 0; i < 4; i++) await send(a, FIRST, () => gaveUp++);
    expect(a.enters()).toBe(4);
    expect(a.box()).toBe("");
    expect(a.bodies).toEqual([FIRST]);
    expect(gaveUp).toBe(1);
    expect(await send(a, NEXT)).toBe(true);
    expect(a.taken).toEqual([NEXT]);
  });

  it.each([
    ["added", (box: string) => `${box} and also this`],
    ["cut", (box: string) => box.slice(0, -12)],
    ["replaced", () => "something of my own entirely"],
    ["put in front of", (box: string) => `no, ${box}`],
    ["put ?! behind", (box: string) => `${box}?!`],
    ["put an emoji behind", (box: string) => `${box} 🎉`],
  ])(
    "leaves a box a person %s words in, and gives up",
    async (_how, change) => {
      const a = claude(() => true);
      let gaveUp = 0;
      await send(a, FIRST, () => gaveUp++);
      const theirs = change(a.box());
      a.set(theirs);
      await send(a, FIRST, () => gaveUp++);
      expect(a.box()).toBe(theirs);
      expect(a.enters()).toBe(1);
      expect(gaveUp).toBe(1);
      expect(await send(a, NEXT)).toBe(false);
      expect(a.box()).toBe(theirs);
      expect(a.bodies).toEqual([FIRST]);
    },
  );

  it("keeps words typed at the last Enter, right before it would remove", async () => {
    const a = claude(
      () => true,
      (n) => (n === 4 ? " wait" : ""),
    );
    let gaveUp = 0;
    for (let i = 0; i < 4; i++) await send(a, FIRST, () => gaveUp++);
    expect(a.box()).toBe(`${FIRST} wait`);
    expect(a.enters()).toBe(4);
    expect(gaveUp).toBe(1);
  });

  it("leaves a long pasted box, and the next message says why it waits", async () => {
    const a = claude(() => true);
    let saved: OutboxState = {};
    const told: string[] = [];
    const outbox = createOutbox({
      store: {
        load: () => structuredClone(saved),
        save: (x) => void (saved = structuredClone(x)),
      },
      onRefused: (_agent, waiting) =>
        void told.push(...waiting.map((m) => m.text)),
      routes: [
        typingRoute({
          state: async () => "idle",
          hasDraft: () => false,
          type: async (_agent, text) => {
            let gaveUp = false;
            const typed = await send(a, text, () => (gaveUp = true));
            return gaveUp ? "gave-up" : typed;
          },
        }),
      ],
    });
    outbox.send("s8", LONG, { kind: "person" });
    outbox.send("s8", NEXT, { kind: "person" });
    for (let i = 0; i < 6; i++) await outbox.tick("s8");
    const [first, next] = outbox.status("s8");
    expect([first!.state, first!.reason]).toEqual([
      "failed",
      "could-not-confirm",
    ]);
    expect([next!.state, next!.detail]).toEqual(["waiting", "not_at_prompt"]);
    expect(told).toContain(NEXT);
    expect(a.enters()).toBe(4);
    expect(a.box()).toBe(LONG);
    expect(a.bodies).toEqual([LONG]);
  });

  it.each([
    ["a word beside it", `${PASTED} and this`],
    ["another number", "[Pasted text #2 +40 lines]"],
    ["a number that only looks alike", "[Pasted text #14 +0 lines]"],
    ["a lone bar", `${PASTED} |`],
  ])(
    "leaves a pasted box with %s, and the next message says why",
    async (_how, theirs) => {
      const a = claude(() => true);
      let gaveUp = 0;
      await send(a, LONG, () => gaveUp++);
      a.set(theirs);
      await send(a, LONG, () => gaveUp++);
      let refused = 0;
      const next = await sendFirstInstruction(a.d, "s1", "den-claude", NEXT, {
        quietMs: 20,
        maxMs: 500,
        onNotAtPrompt: () => refused++,
      });
      expect([next, refused, gaveUp]).toEqual([false, 1, 1]);
      expect(a.box()).toBe(theirs);
      expect(a.enters()).toBe(1);
    },
  );

  it("sends a long message once when the first Enter is ignored", async () => {
    let asked = 0;
    const a = claude(() => (asked++ < 1 ? "ignore" : false));
    expect(await send(a, LONG)).toBe(false);
    expect(await send(a, LONG)).toBe(true);
    expect(a.enters()).toBe(2);
    expect(a.taken).toEqual([LONG]);
    expect(a.bodies).toEqual([LONG]);
  });

  it.each([
    ["a restart of Den", 0],
    ["a restart after the ten minutes", 11 * 60_000],
  ])(
    "counts its presses on through %s, with no new copy",
    async (_how, age) => {
      const a = claude(() => true);
      let gaveUp = 0;
      await send(a, FIRST, () => gaveUp++);
      const file = path.join(a.d.stateDir(), "typed-unsent.json");
      const kept = JSON.parse(fs.readFileSync(file, "utf-8"));
      kept.s1.at -= age;
      fs.writeFileSync(file, JSON.stringify(kept));
      unsent.clear();
      for (let i = 0; i < 3; i++) await send(a, FIRST, () => gaveUp++);
      expect([a.enters(), gaveUp]).toEqual([4, 1]);
      expect(a.bodies).toEqual([FIRST]);
    },
  );

  const QUOTED =
    "[den:m1] Reply to this comment:\n> the button is too small\nPlease fix it today.";

  it.each([
    ["added words in front of", (box: string) => `no, ${box}`],
    ["changed the first line of", (box: string) => box.replace("Reply", "No")],
    ["added words behind", (box: string) => `${box} not`],
  ])("gives up on a quoted message a person %s", async (_how, change) => {
    const a = claude(() => true);
    let gaveUp = 0;
    await send(a, QUOTED, () => gaveUp++);
    const theirs = change(a.box());
    a.set(theirs);
    expect(await send(a, QUOTED, () => gaveUp++)).toBe(false);
    expect([a.enters(), gaveUp]).toEqual([1, 1]);
    expect(a.box()).toBe(theirs);
  });

  it("sends a quoted message once when the first Enter is ignored", async () => {
    let asked = 0;
    const a = claude(() => (asked++ < 1 ? "ignore" : false));
    expect(await send(a, QUOTED)).toBe(false);
    expect(await send(a, QUOTED)).toBe(true);
    expect([a.enters(), a.taken]).toEqual([2, [QUOTED]]);
  });

  it("ends the message as could-not-confirm and types the next one", async () => {
    const a = claude((t) => t === FIRST);
    let saved: OutboxState = {};
    const outbox = createOutbox({
      store: {
        load: () => structuredClone(saved),
        save: (x) => void (saved = structuredClone(x)),
      },
      routes: [
        typingRoute({
          state: async () => "idle",
          hasDraft: () => false,
          type: async (_agent, text) => {
            let gaveUp = false;
            const typed = await send(a, text, () => (gaveUp = true));
            return gaveUp ? "gave-up" : typed;
          },
        }),
      ],
    });
    outbox.send("s8", FIRST, { kind: "person" });
    outbox.send("s8", NEXT, { kind: "person" });
    for (let i = 0; i < 8; i++) await outbox.tick("s8");
    const [first, next] = outbox.status("s8");
    expect([first!.state, first!.reason]).toEqual([
      "failed",
      "could-not-confirm",
    ]);
    expect(next!.state).toBe("sent-not-confirmed");
    expect(a.enters()).toBe(5);
    expect(a.taken).toEqual([NEXT]);
  });
});
