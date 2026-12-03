import { describe, expect, it } from "@jest/globals";

describe("issue 2191 red proof: a failing test", () => {
  it("fails on purpose", () => {
    expect(1 + 1).toBe(3);
  });
});
