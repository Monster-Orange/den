import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { dialogOf } from "../../../src/shared/agents/dialog-text.js";

const fixture = (p: string) =>
  fs.readFileSync(path.join(__dirname, "../../fixtures", p), "utf-8");
const lines = (s: string) => s.split(/\r?\n/).join("\r\n");

describe("issue 2583: a dialog's text and choices, read off the screen", () => {
  it("reads unnumbered choices (the folder trust capture)", () => {
    const d = dialogOf(
      lines(fixture("claude-code-screens/1-trust.raw")),
      "den-claude",
    )!;
    expect(d.choices).toHaveLength(2);
    expect(d.text).toContain("/tmp/project");
  });

  it("reads numbered choices (the tool permission capture)", () => {
    const d = dialogOf(
      lines(fixture("claude-code-screens/3-tool-dialog.raw")),
      "den-claude",
    )!;
    expect(d.choices).toHaveLength(4);
    expect(d.question.endsWith("?")).toBe(true);
    expect(d.text).toContain("touch made.txt");
  });

  it.each(["codex", "gemini"])("reads %s's approval screen", (rt) => {
    const d = dialogOf(
      lines(fixture(`agent-screens/${rt}/blocked-approval.txt`)),
      rt,
    )!;
    expect(d.choices.length).toBeGreaterThanOrEqual(2);
  });

  it("is nothing at an input prompt, even with a numbered draft", () => {
    for (const screen of [
      "Done.\r\n\r\n────────\r\n❯ \r\n────────\r\n",
      "────────\r\n❯ 1. first\r\n  2. second\r\n────────\r\n",
    ])
      expect(dialogOf(screen, "den-claude")).toBeNull();
  });

  it("gives one key to the same question in different folders", () => {
    const ask = (dir: string) =>
      dialogOf(
        lines(
          `Trust this folder?\n\n  ${dir}\n\n❯ 1. Yes\n  2. No\n\nEsc to cancel\n`,
        ),
        "den-claude",
      )!.key;
    expect(ask("/work/north/a")).toBe(ask("/work/south/bb"));
    expect(ask("/work/north/a")).not.toBe(
      dialogOf(
        lines("Delete it?\n\n❯ 1. Yes\n  2. No\n\nEsc to cancel\n"),
        "den-claude",
      )!.key,
    );
  });

  it("masks a secret on the screen", () => {
    const token = "ghp_" + "a1B2".repeat(9);
    const d = dialogOf(
      lines(
        `Run this?\n  curl -H "Authorization: token ${token}"\n\n❯ 1. Yes\n  2. No ${token}\n\nEsc to cancel\n`,
      ),
      "den-claude",
    )!;
    expect(JSON.stringify(d)).not.toContain(token);
  });
});
