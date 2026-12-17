import { describe, expect, it } from "@jest/globals";
import type { HostClient } from "../../../src/sessions/client.js";
import {
  settleOwnText,
  type Unsent,
} from "../../../src/agents/typed-box-cli.js";
import { getRuntime } from "../../../src/shared/agents/runtime.js";
import "../../../src/shared/agents/runtimes.js";

const TEXT = `Den: GitHub watch gw-2645 finished: acme/app pull request 7 (head abc1234): 3 passed, 0 failed. ${"All passed. ".repeat(6)}`;
const MIN = 60_000;

const emptyBox = `\x1b[2J\x1b[H⏺ Done.\r\n${"─".repeat(40)}\r\n❯ \r\n${"─".repeat(40)}`;

const client = {
  scrollback: async () => Buffer.from(emptyBox, "utf-8"),
} as unknown as HostClient;

const agedSeen = (): Unsent => ({
  text: TEXT,
  at: Date.now() - 11 * MIN,
  footer: 0,
  seen: true,
  pressed: 0,
  pressedBox: "",
  pressedUnder: "",
});

async function settle(mayRetype: boolean) {
  let forgotten = false;
  const found = await settleOwnText(client, "s1", getRuntime("den-claude"), {
    left: agedSeen(),
    said: emptyBox,
    check: "ok",
    forget: () => (forgotten = true),
    mayRetype: async () => mayRetype,
  });
  return { found, forgotten };
}

describe("issue 2645: a seen notice that is aged still asks the retype gate", () => {
  it("text gone, frame complete, aged, the gate says no: held as not_at_prompt, kept", async () => {
    const { found, forgotten } = await settle(false);
    expect([forgotten, found?.check, found?.retyped]).toEqual([
      false,
      "not_at_prompt",
      undefined,
    ]);
  }, 30_000);

  it("text gone, frame complete, aged, the gate says yes: let go and retyped once", async () => {
    const { found, forgotten } = await settle(true);
    expect([forgotten, found?.check, found?.retyped]).toEqual([true, "ok", 1]);
  }, 30_000);
});
