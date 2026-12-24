import { describe, expect, it } from "@jest/globals";
import { costOf } from "../../../src/coach/page.js";
import { judgeReport, type ModelRun } from "../../../src/coach/judge.js";
import { improvedOf } from "../../../src/coach/improved.js";
import {
  coachApplyFor,
  coachCovered,
  type CoachPersona,
} from "../../../src/coach/findings.js";
import { askMetrics, type AskStats } from "../../../src/coach/asks.js";
import { coachWindow, type CoachReport } from "../../../src/coach/breakdown.js";
import { JUDGE_DEFAULTS } from "../../../src/coach/settings.js";

const NOW = Date.parse("2026-11-22T12:00:00.000Z");
const on = { ...JUDGE_DEFAULTS, enabled: true };
const send = (n: number) => ({
  at: NOW - 1000 + n,
  to: "Builder",
  hash: `h${n}`,
  text: "The person asked me to merge it now.",
});

function report(sends: number): CoachReport {
  const stats: AskStats = {
    asks: [],
    sends: Array.from({ length: sends }, (_, n) => send(n)),
    received: [],
    prompts: [],
  };
  return {
    version: 1,
    ranAt: new Date(NOW).toISOString(),
    window: coachWindow(NOW, 7),
    agents: [
      {
        agent: "a1",
        workspace: "shop",
        persona: "builder",
        runtime: "den-claude",
        conversations: { inWindow: 1, total: 1, byWhy: {} },
        transcripts: 1,
        asks: { metrics: askMetrics([stats], 7), stats },
      },
    ],
    totals: {} as CoachReport["totals"],
    totalsPerDay: {},
    cost: { model: null, tokens: 0 },
    findings: [],
  };
}

const says =
  (yes: boolean): ModelRun =>
  async (prompt) => ({
    text: JSON.stringify(
      [...prompt.matchAll(/"id":"(relay:a1:\d+)"/g)].map((m) => ({
        id: m[1],
        yes,
      })),
    ),
    tokens: 10,
  });

const moved = (r: CoachReport) =>
  improvedOf(
    {
      "relay:a1": {
        approval: "x",
        at: new Date(NOW - 86_400_000).toISOString(),
        was: 5,
      },
    },
    () => ({ state: "applied" }),
    r.ranAt,
    r.findings ?? [],
    r.judged_kinds,
  )["relay:a1"].moved;

describe("2757: an improved judged finding is measured only when the judge finished", () => {
  const rows: [string, number, typeof on, ModelRun][] = [
    ["the judge is off", 1, { ...on, enabled: false }, says(false)],
    [
      "the day's budget is spent",
      1,
      { ...on, budget_tokens_day: 1 },
      says(false),
    ],
    [
      "the model call fails",
      1,
      on,
      async () => {
        throw new Error("boom");
      },
    ],
    ["max_items cuts the kind", 2, { ...on, max_items: 1 }, says(false)],
    [
      "the answer misses an item",
      1,
      on,
      async () => ({ text: "[]", tokens: 1 }),
    ],
  ];
  it.each(rows)("stays pending when %s", async (_n, sends, settings, run) => {
    const r = report(sends);
    await judgeReport(r, settings, run);
    expect(moved(r)).toBeUndefined();
  });

  it.each([0, 2])(
    "is cleared when the judge finishes %d candidates and finds nothing",
    async (sends) => {
      const r = report(sends);
      await judgeReport(r, on, says(false));
      expect(moved(r)).toBe("cleared");
    },
  );
});

describe("2757: a second agent on the same persona is covered", () => {
  it.each(["ask_wait", "msg_repeat", "repeat_ask", "trivial_ask", "relay"])(
    "%s",
    (kind) => {
      const f = { kind, persona: "worker", workspace: "shop" } as never;
      const base: CoachPersona = {
        instructions: "Base.",
        allowedCommands: [],
        shipped: false,
      };
      const first = coachApplyFor(
        f,
        () => true,
        () => base,
      )!;
      const once = { ...base, instructions: String(first.args.instructions) };
      expect(
        coachApplyFor(
          f,
          () => true,
          () => once,
        ),
      ).toBeUndefined();
      expect(
        coachCovered(
          f,
          () => true,
          () => once,
        ),
      ).toBe(true);
      expect(
        coachCovered(
          f,
          () => true,
          () => base,
        ),
      ).toBe(false);
    },
  );
});

describe("2757: each judged kind says what it counted", () => {
  it("no two of them share a count sentence", () => {
    const units = (["repeat_ask", "trivial_ask", "relay"] as const).map(
      (kind) => costOf({ kind, evidence: { judged_yes: 3 } }, 7).unit,
    );
    expect(new Set(units).size).toBe(3);
  });
});
