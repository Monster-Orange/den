import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import {
  coachTabView,
  improveDialogBody,
  previewAdd,
  willItems,
  boxText,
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

const W = {
  from: "2026-11-15T12:00:00.000Z",
  to: "2026-11-22T12:00:00.000Z",
  days: 7,
};
const DENIED = {
  id: "denials:worker",
  kind: "denials",
  agent: "worker",
  workspace: "shop",
  title: "t",
  evidence: { denials_per_day: 30 },
  proposal: "p",
  window: W,
  persona: "worker",
  refused: [
    { label: "gh pr", rule: "gh pr", n: 9 },
    { label: "Write", n: 4 },
  ],
  apply: {
    action: "persona_update",
    args: { id: "worker" },
    change: "c",
    reversible: "r",
    add: "ADDED-TEXT",
    copy: true,
  },
};
const view = (findings: unknown[], improved?: unknown) =>
  coachTabView({
    improved,
    ok: true,
    settings: { enabled: true, findings: {} },
    report: {
      version: 1,
      ranAt: W.to,
      window: W,
      agents: [],
      totals: {},
      totalsPerDay: {},
      cost: { model: null, tokens: 0 },
    },
    findings,
    dismissed: [],
  });

describe("Coach findings: Improve and Tell", () => {
  it("gives a finding a primary Improve and a Tell, in the table and the cards", () => {
    const html = view([DENIED]);
    expect(
      html.match(
        /class="den-btn primary [^"]*" data-act="coach-improve" data-id="denials:worker"/g,
      ),
    ).toHaveLength(2);
    expect(html.match(/data-act="coach-tell"/g)).toHaveLength(2);
    expect(html).not.toContain("co.ap.none");
  });

  it("keeps Tell when there is no change to offer", () => {
    const html = view([{ ...DENIED, apply: undefined }]);
    expect(html).not.toContain('data-act="coach-improve"');
    expect(html).toContain('data-act="coach-tell"');
  });

  it("says when it was improved and how the number moved", () => {
    const html = view([
      {
        ...DENIED,
        improved: { at: W.to, was: 30, now: 12, moved: "down" },
      },
    ]);
    expect(html).toContain('data-improved="down"');
  });

  it("still draws the improved list when the finding is gone", () => {
    const html = view([], {
      "denials:worker": { at: W.to, was: 30, now: 12, moved: "down" },
    });
    expect(html).toContain('data-note="coach-improved"');
    expect(html).toContain('data-improved="down"');
  });

  it("shows the change in the dialog, with an allow choice only for a rule", () => {
    const body = improveDialogBody(DENIED);
    expect(body).toContain("ADDED-TEXT");
    expect(body.match(/data-rule="/g)).toHaveLength(1);
    expect(body).toContain('data-rule="gh pr"');
    expect(body).toContain("co.im.copy");
  });

  it("never lets a refused action's label become markup", () => {
    const body = improveDialogBody({
      ...DENIED,
      refused: [{ label: "<img src=x onerror=1>", n: 3 }],
    });
    expect(body).not.toContain("<img");
    expect(body).toContain("&lt;img");
  });
});

describe("the preview follows what is ticked to allow", () => {
  const add = "STOP: `gh pr`, `Write`. END";

  it("lists only what stays refused", () => {
    expect(previewAdd(add, DENIED.refused, [])).toBe(add);
    expect(previewAdd(add, DENIED.refused, ["gh pr"])).toBe(
      "STOP: `Write`. END",
    );
  });

  it("is empty when everything is allowed", () => {
    expect(
      previewAdd("STOP: `gh pr`. END", [DENIED.refused[0]], ["gh pr"]),
    ).toBe("");
  });
});

describe("issue 3379: the dialog says what Apply will do", () => {
  const F = {
    kind: "denials",
    agent: "builder",
    persona: "worker",
    window: { days: 7 },
    refused: [
      { label: "cd", n: 27 },
      { label: "gh pr", rule: "gh pr", n: 4 },
      {
        label: "Read",
        n: 21,
        paths: [{ path: "src/a.ts" }, { path: "/x/y", hidden: true }],
      },
    ],
    apply: { add: "- one\n- " + "x".repeat(200) },
  } as never;

  it("has a row per command, a row per path, and fits the text box", () => {
    const html = improveDialogBody(F);
    expect(html.match(/data-note="coach-persona-line"/g)).toHaveLength(1);
    expect(html.match(/class="co-rule"/g)).toHaveLength(2);
    expect(html.match(/class="co-path"/g)).toHaveLength(2);
    expect(html.match(/data-note="coach-hidden"/g)).toHaveLength(1);
    expect(Number(/rows="(\d+)"/.exec(html)![1])).toBeGreaterThanOrEqual(7);
  });

  it("lists each separate change once; the files line is its own bullet", () => {
    const will = (files: boolean, text?: string, allowed: string[] = []) =>
      willItems(
        { ...(F as object), apply: { add: text, files } } as never,
        text,
        allowed,
      ).map((x: string) => x.split(/[:\]]/)[0]);
    expect(will(true, "- a")).toEqual([
      "[co.ap.will.line",
      "[co.ap.will.files",
    ]);
    expect(will(true)).toEqual(["[co.ap.will.files"]);
    expect(will(false, "- a\n- b", ["gh pr"])).toEqual([
      "[co.ap.will.lines",
      "[co.ap.will.allow",
    ]);
  });

  it("only files refused: no box", () => {
    const html = improveDialogBody({
      ...(F as object),
      apply: { files: true },
    } as never);
    expect(html).not.toContain("<textarea");
  });

  it("says under each path why nothing can be ticked", () => {
    const html = improveDialogBody(F);
    expect(html.match(/co\.im\.path\.later/g)).toHaveLength(1);
    expect(html.match(/co\.im\.hidden/g)).toHaveLength(1);
  });
});

describe("issue 3379: ticking Allow keeps what the person typed", () => {
  const refused = [{ label: "gh pr", rule: "gh pr", n: 4 }];
  const f = { refused, apply: { add: "- a" } } as never;
  const typed = [
    "- These are refused here, so stop asking for them: `gh pr`, `rm`.",
    "- Keep `gh pr` output short.",
  ].join("\n");

  it("edited box: only the stop-asking line loses the allowed command", () => {
    expect(boxText(f, typed, true, ["gh pr"]).split("\n")).toEqual([
      "- These are refused here, so stop asking for them: `rm`.",
      "- Keep `gh pr` output short.",
    ]);
  });

  it("untouched box: built from Den's own text", () => {
    expect(boxText(f, "ignored", false, ["gh pr"])).toBe("- a");
  });
});
