import { afterEach, describe, expect, it, jest } from "@jest/globals";
import type { HostClient } from "../../../src/sessions/client.js";
import {
  settleOwnText,
  takePressedThrough,
  type Unsent,
} from "../../../src/agents/typed-box-cli.js";
import { getRuntime } from "../../../src/shared/agents/runtime.js";
import "../../../src/shared/agents/runtimes.js";

const MIN = 60_000;
const emptyBox = `\x1b[2J\x1b[H⏺ Done.\r\n${"─".repeat(40)}\r\n❯ \r\n${"─".repeat(40)}`;
const client = {
  scrollback: async () => Buffer.from(emptyBox, "utf-8"),
} as unknown as HostClient;

const left = (text: string, pressed: number | undefined): Unsent => ({
  text,
  at: Date.now() - 1000,
  footer: 0,
  seen: true,
  ...(pressed === undefined
    ? {}
    : { pressed, pressedBox: "", pressedUnder: "" }),
});

async function settle(sid: string, text: string, pressed: number | undefined) {
  await settleOwnText(client, sid, getRuntime("den-claude"), {
    left: left(text, pressed),
    said: emptyBox,
    check: "ok",
    forget: () => undefined,
  });
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe("issue 2802: the pressed-through mark", () => {
  it("is taken once: the second take finds nothing", async () => {
    await settle("s-take", "notice one", 0);
    expect([
      takePressedThrough("s-take", "notice one"),
      takePressedThrough("s-take", "notice one"),
    ]).toEqual([true, false]);
  }, 30_000);

  it("is not noted when the Enter was never pressed", async () => {
    await settle("s-unpressed", "notice two", undefined);
    expect(takePressedThrough("s-unpressed", "notice two")).toBe(false);
  }, 30_000);

  it("is dropped once it is older than ten minutes", async () => {
    await settle("s-aged", "notice three", 0);
    const now = Date.now();
    jest.spyOn(Date, "now").mockReturnValue(now + 11 * MIN);
    expect(takePressedThrough("s-aged", "notice three")).toBe(false);
  }, 30_000);
});
