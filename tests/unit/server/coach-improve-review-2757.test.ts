import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { coachApplyFor } from "../../../src/coach/findings.js";
import {
  coachTabView,
  improveDialogBody,
} from "../../../src/coach/ui/coach-tab.js";

const g = globalThis as unknown as { window?: unknown };
const had = g.window;
beforeAll(() => {
  g.window = {
    denShell: {
      t: (k: string, v?: Record<string, unknown>) =>
        `[${k}${v ? `:${Object.values(v).join("|")}` : ""}]`,
    },
  };
});
afterAll(() => {
  g.window = had;
});

const F = {
  id: "denials:worker",
  kind: "denials",
  agent: "worker",
  workspace: "shop",
  persona: "be-dev",
  evidence: { denials_per_day: 30 },
  refused: [
    { label: "gh pr", rule: "gh pr", n: 9 },
    { label: "Write", n: 4 },
  ],
  apply: { action: "persona_update", args: {}, add: "PROPOSED" },
};
const persona = () => ({
  instructions: "Base.",
  allowedCommands: [],
  shipped: false,
});

describe("Improve: the person's own words", () => {
  it("adds the edited text in place of the proposal", () => {
    const a = coachApplyFor(F, () => true, persona, [], "MY OWN LINE")!;
    expect(String(a.args.instructions)).toContain("MY OWN LINE");
    expect(a.add).toBe("MY OWN LINE");
  });

  it("offers the proposal in a box that can be edited", () => {
    expect(improveDialogBody(F)).toMatch(
      /<textarea [^>]*data-add[^>]*>PROPOSED<\/textarea>/,
    );
  });

  it("names the agent and its persona in the change", () => {
    expect(improveDialogBody(F)).toContain(
      "[co.ap.change.denials:be-dev|worker]",
    );
  });

  it("says why a refusal that is not a command can't be allowed", () => {
    expect(improveDialogBody(F).match(/data-note="coach-no-allow"/g)).toHaveLength(
      1,
    );
  });

  it("on a phone card, puts Tell and Dismiss side by side", () => {
    const html = coachTabView({
      ok: true,
      settings: { enabled: true, findings: {} },
      report: {
        version: 1,
        ranAt: "2026-11-22T00:00:00.000Z",
        window: {
          from: "2026-11-15T00:00:00.000Z",
          to: "2026-11-22T00:00:00.000Z",
          days: 7,
        },
        agents: [],
        totals: {},
        totalsPerDay: {},
        cost: { model: null, tokens: 0 },
      },
      findings: [F],
      dismissed: [],
    });
    expect(html).toMatch(
      /<div class="co-fpair"><button [^>]*data-act="coach-tell"[^>]*>[^<]*<\/button><button [^>]*data-act="coach-dismiss"/,
    );
  });
});
