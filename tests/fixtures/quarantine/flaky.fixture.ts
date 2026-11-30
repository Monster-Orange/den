import { describe, expect, it } from "@jest/globals";

describe("quarantine fixture", () => {
  it("the flaky one", () => {
    expect(
      process.env.DEN_QUARANTINE_FIXTURE_FAIL === "1" ? "red" : "green",
    ).toBe("green");
  });

  it("the flaky one's neighbour", () => {
    expect(1 + 1).toBe(2);
  });
});
