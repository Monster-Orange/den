import { describe, expect, it } from "@jest/globals";
import type { HostClient } from "../../../src/sessions/client.js";
import { boxHolds, pressEnter } from "../../../src/agents/typed-box-cli.js";
import { getRuntime } from "../../../src/shared/agents/runtime.js";
import "../../../src/shared/agents/runtimes.js";

const TEXT = `Den: GitHub watch gw-2784 finished: acme/app pull request 7 (head abc1234): 3 passed, 0 failed. ${"All passed. ".repeat(6)}`;
const WITH = `\x1b[2J\x1b[H⏺ working\r\n${"─".repeat(40)}\r\n❯ ${TEXT}\r\n${"─".repeat(40)}`;
const GAP = "\x1b[2J\x1b[H⏺ working\r\n";
const HALF = `\x1b[2J\x1b[H⏺ working\r\n${"─".repeat(40)}\r\n❯ `;

const TRIALS = 10;

async function wrong(period: number, gapMs: number, gap: string) {
  const rt = getRuntime("den-claude");
  let sentWrongly = 0;
  for (let i = 0; i < TRIALS; i++) {
    const t0 = Date.now() - Math.round((i * period) / TRIALS);
    const client = {
      write: () => undefined,
      scrollback: async () =>
        Buffer.from((Date.now() - t0) % period < gapMs ? gap : WITH, "utf-8"),
    } as unknown as HostClient;
    if (
      await pressEnter(
        client,
        "s1",
        "\r",
        (screen) => !boxHolds(screen, TEXT),
        rt,
      )
    )
      sentWrongly++;
  }
  return sentWrongly;
}

describe("issue 2784: Enter that the runtime ignored is never counted as taken", () => {
  for (const [period, gapMs] of [
    [120, 50],
    [250, 50],
    [500, 100],
  ] as const)
    for (const [name, gap] of [
      ["the box missing", GAP],
      ["the box half drawn", HALF],
    ] as const)
      it(`redrawn every ${period} ms with ${name} for ${gapMs} ms: never counted as sent`, async () => {
        expect(await wrong(period, gapMs, gap)).toBe(0);
      }, 120_000);
});
