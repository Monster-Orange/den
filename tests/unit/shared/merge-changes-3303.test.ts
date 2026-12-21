import { describe, expect, it } from "@jest/globals";
import { mergeChanges } from "../../../src/shared/merge-changes.js";

describe("issue 3303: apply only one save's changes to the newer file", () => {
  it("keeps what others set, added or cleared, and applies this save's sets and clears", () => {
    const was = { a: 1, b: { x: 1, y: [1] }, gone: "old", theirs: 1 };
    const mine = { a: 2, b: { x: 1, y: [2] }, theirs: 1 };
    const now = { a: 1, b: { x: 9, y: [1], z: 3 }, gone: "old", added: true };
    expect(mergeChanges<object>(was, mine, now)).toEqual({
      a: 2,
      b: { x: 9, y: [2], z: 3 },
      added: true,
    });
  });

  it("clearing a whole block keeps a key another save put in it", () => {
    const was = { agents: { mode: "a" } };
    expect(
      mergeChanges<object>(was, {}, { agents: { mode: "a", pins: ["p"] } }),
    ).toEqual({ agents: { pins: ["p"] } });
    expect(mergeChanges<object>(was, {}, was)).toEqual({});
  });
});
