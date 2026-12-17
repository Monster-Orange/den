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

const left = (
  text: string,
  pressed: number | undefined,
  deliveryId: string | undefined,
): Unsent => ({
  text,
  ...(deliveryId ? { deliveryId } : {}),
  at: Date.now() - 1000,
  footer: 0,
  seen: true,
  ...(pressed === undefined
    ? {}
    : { pressed, pressedBox: "", pressedUnder: "" }),
});

async function settle(
  sid: string,
  id: string | undefined,
  pressed: number | undefined,
) {
  await settleOwnText(client, sid, getRuntime("den-claude"), {
    left: left("the text", pressed, id),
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
    await settle("s-take", "dv-1", 0);
    expect([
      takePressedThrough("s-take", "dv-1"),
      takePressedThrough("s-take", "dv-1"),
    ]).toEqual([true, false]);
  }, 30_000);

  it("is not noted when the Enter was never pressed", async () => {
    await settle("s-unpressed", "dv-2", undefined);
    expect(takePressedThrough("s-unpressed", "dv-2")).toBe(false);
  }, 30_000);

  it("is dropped once it is older than ten minutes", async () => {
    await settle("s-aged", "dv-3", 0);
    const now = Date.now();
    jest.spyOn(Date, "now").mockReturnValue(now + 11 * MIN);
    expect(takePressedThrough("s-aged", "dv-3")).toBe(false);
  }, 30_000);

  it("is keyed on the delivery id: another id with the same text finds nothing, and none is noted without an id", async () => {
    await settle("s-key", "dv-4", 0);
    await settle("s-noid", undefined, 0);
    expect([
      takePressedThrough("s-key", "dv-other"),
      takePressedThrough("s-noid", "the text"),
      takePressedThrough("s-key", "dv-4"),
    ]).toEqual([false, false, true]);
  }, 30_000);
});
