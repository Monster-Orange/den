import { afterEach, describe, expect, it } from "@jest/globals";
import type { HostClient } from "../../../src/sessions/client.js";
import {
  settleOwnText,
  type Unsent,
} from "../../../src/agents/typed-box-cli.js";
import { getRuntime } from "../../../src/shared/agents/runtime.js";
import "../../../src/shared/agents/runtimes.js";

const TEXT = `Den: GitHub watch gw-2784 finished: acme/app pull request 7 (head abc1234): 3 passed, 0 failed. ${"All passed. ".repeat(6)}`;
const MIN = 60_000;

const client = (screen: string) =>
  ({
    scrollback: async () => Buffer.from(screen, "utf-8"),
  }) as unknown as HostClient;

const claudeScreen = (box: string) =>
  `\x1b[2J\x1b[H⏺ Done.\r\n${"─".repeat(40)}\r\n❯ ${box}\r\n${"─".repeat(40)}`;
const plainScreen =
  "\x1b[2J\x1b[Hsome words the runtime drew\r\nmore words\r\n";

const seenLeft = (ageMin: number): Unsent => ({
  text: TEXT,
  at: Date.now() - ageMin * MIN,
  footer: 0,
  seen: true,
  pressed: 0,
  pressedBox: "",
  pressedUnder: "",
});

async function settle(runtime: string, screen: string, ageMin: number) {
  const rt = getRuntime(runtime);
  let forgotten = false;
  const found = await settleOwnText(client(screen), "s1", rt, {
    left: seenLeft(ageMin),
    said: screen,
    check: "ok",
    forget: () => (forgotten = true),
  });
  return { found, forgotten };
}

afterEach(() => undefined);

describe("issue 2784: the second look only asks whether our text is still there", () => {
  for (const runtime of ["codex", "gemini"])
    for (const age of [1, 11, 600])
      it(`${runtime}, whose box Den can't read: a text seen ${age} min ago is let go`, async () => {
        const { found, forgotten } = await settle(runtime, plainScreen, age);
        expect([forgotten, found?.check]).toEqual([true, "ok"]);
      }, 20_000);

  for (const age of [11, 600])
    it(`claude with other words in the box, text seen ${age} min ago: let go`, async () => {
      const { found, forgotten } = await settle(
        "den-claude",
        claudeScreen("Try asking me about the tests"),
        age,
      );
      expect(forgotten).toBe(true);
      expect(found?.check).not.toBe("not_at_prompt");
    }, 20_000);

  it("claude with other words in the box, text seen 1 min ago: still held", async () => {
    const { found, forgotten } = await settle(
      "den-claude",
      claudeScreen("Try asking me about the tests"),
      1,
    );
    expect([forgotten, found?.check]).toEqual([false, "not_at_prompt"]);
  }, 20_000);

  it("claude with an empty box: let go after a second look", async () => {
    const { found, forgotten } = await settle("den-claude", claudeScreen(""), 1);
    expect([forgotten, found?.check]).toEqual([true, "ok"]);
  }, 20_000);

  it("claude whose second look shows our text again: held, not forgotten", async () => {
    const rt = getRuntime("den-claude");
    let forgotten = false;
    const empty = claudeScreen("");
    let looks = 0;
    const c = {
      scrollback: async () =>
        Buffer.from(++looks > 0 ? claudeScreen(TEXT) : empty, "utf-8"),
    } as unknown as HostClient;
    const found = await settleOwnText(c, "s1", rt, {
      left: seenLeft(1),
      said: empty,
      check: "ok",
      forget: () => (forgotten = true),
    });
    expect([forgotten, found?.check]).toEqual([false, "not_at_prompt"]);
  }, 20_000);

  it("claude whose first look shows our text and later ones an empty box: held, not forgotten", async () => {
    const rt = getRuntime("den-claude");
    let forgotten = false;
    const empty = claudeScreen("");
    let looks = 0;
    const c = {
      scrollback: async () =>
        Buffer.from(++looks === 1 ? claudeScreen(TEXT) : empty, "utf-8"),
    } as unknown as HostClient;
    const found = await settleOwnText(c, "s1", rt, {
      left: seenLeft(1),
      said: empty,
      check: "ok",
      forget: () => (forgotten = true),
    });
    expect([forgotten, found?.check]).toEqual([false, "not_at_prompt"]);
  }, 20_000);

  it("claude whose box stays half drawn at the last look: held, not forgotten", async () => {
    const rt = getRuntime("den-claude");
    let forgotten = false;
    const empty = claudeScreen("");
    const half = `\x1b[2J\x1b[H⏺ Done.\r\n${"─".repeat(40)}\r\n❯ `;
    const c = {
      scrollback: async () => Buffer.from(half, "utf-8"),
    } as unknown as HostClient;
    const found = await settleOwnText(c, "s1", rt, {
      left: seenLeft(1),
      said: empty,
      check: "ok",
      forget: () => (forgotten = true),
    });
    expect([forgotten, found?.check]).toEqual([false, "not_at_prompt"]);
  }, 30_000);
});
