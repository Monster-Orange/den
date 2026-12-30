import { describe, expect, it } from "@jest/globals";
import { takeBack } from "../../../src/coach/undo-text.js";

const LONG = `description: ${"x-word ".repeat(16).trim()}`;
const BLOCK = "<!-- coach:denials -->\nx-coach-line";

const file = (front: string[], body: string[]) =>
  ["---", ...front, "---", ...body, ""].join("\n");

const HEAD = ["name: be-dev", LONG, "allowed_commands:"];

describe("issue 3502: Undo leaves every other byte as the person wrote it", () => {
  it.each([
    [
      "comments above and beside other items",
      ["  # x-above", "  - git status   # x-beside", "  - npm test"],
      ["  # x-above", "  - git status   # x-beside"],
    ],
    [
      "comments around the removed item",
      ["  - git push", "  # x-above", "  - npm test", "  # x-below"],
      ["  - git push", "  # x-above", "  # x-below"],
    ],
    [
      "a comment beside the removed item",
      ["  - git push", "  - npm test   # x-mine"],
      ["  - git push", "  # x-mine"],
    ],
  ])("%s", (_name, items, left) => {
    const current = file([...HEAD, ...items], ["", "Base."]);
    expect(takeBack(current, { blocks: [], rules: ["npm test"] })).toBe(
      file([...HEAD, ...left], ["", "Base."]),
    );
  });

  it("the last rule takes its key with it, and nothing else", () => {
    const current = file(
      ["name: be-dev", LONG, "allowed_commands:", "  - npm test", "x: 1"],
      ["Base."],
    );
    expect(takeBack(current, { blocks: [], rules: ["npm test"] })).toBe(
      file(["name: be-dev", LONG, "x: 1"], ["Base."]),
    );
  });

  it("a list on one line", () => {
    const current = file(
      ["allowed_commands: [git push, npm test, ls]   # x-mine"],
      ["Base."],
    );
    expect(takeBack(current, { blocks: [], rules: ["npm test"] })).toBe(
      file(["allowed_commands: [git push, ls]   # x-mine"], ["Base."]),
    );
  });

  it("the model line goes back, its comment stays", () => {
    const current = file(
      [LONG, "subagent_model: sonnet   # x-mine"],
      ["Base."],
    );
    expect(
      takeBack(current, {
        blocks: [],
        rules: [],
        model: { from: "opus", to: "sonnet" },
      }),
    ).toBe(file([LONG, "subagent_model: opus   # x-mine"], ["Base."]));
    expect(
      takeBack(current, {
        blocks: [],
        rules: [],
        model: { from: null, to: "sonnet" },
      }),
    ).toBe(file([LONG, "# x-mine"], ["Base."]));
  });

  it.each([
    ["at the end", ["Base.", "", BLOCK], ["Base."]],
    [
      "before a person's text",
      ["Base.", "", BLOCK, "", "x-hand"],
      ["Base.", "", "x-hand"],
    ],
  ])(
    "Coach's text %s, with no blank line after the front matter",
    (_n, body, left) => {
      const current = file([LONG], body);
      expect(takeBack(current, { blocks: [BLOCK], rules: [] })).toBe(
        file([LONG], left),
      );
    },
  );
});
