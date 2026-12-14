import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";

const g = globalThis as unknown as { window?: unknown };
const had = g.window;
beforeAll(() => {
  g.window = { denShell: { t: (k: string) => `[${k}]` } };
});
afterAll(() => {
  g.window = had;
});

const mod = () => import("../../../src/ui/server/public/agent-bands.js");

const row = {
  id: "s-be-dev",
  kind: "agent",
  agent: "be-dev",
  state: "running",
  attn: "idle",
  waiting: true,
  waitingWhy: "dialog",
  dialog: {
    question: "Switch <now>?",
    choices: ["Yes", "No"],
    text: "Heads up\nSwitch <now>?",
  },
};

describe("issue 2583: the row shows the open dialog", () => {
  it("waits on you, not idle", async () => {
    const { rowState } = await mod();
    expect(rowState(row)).toBe("needs");
  });

  it("shows the question and each choice, escaped", async () => {
    const { dialogHtml } = await mod();
    const html = dialogHtml(row);
    expect(html).toContain("data-dialog");
    expect(html).toContain("Switch &lt;now&gt;?");
    expect(html.match(/data-choice/g)).toHaveLength(2);
    expect(html).not.toMatch(/<(button|a|input)\b/);
  });

  it("is empty with no dialog", async () => {
    const { dialogHtml } = await mod();
    expect(dialogHtml({ ...row, dialog: undefined })).toBe("");
  });
});
