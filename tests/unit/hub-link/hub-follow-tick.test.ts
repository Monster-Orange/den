import { describe, expect, it, jest } from "@jest/globals";

const followHubMoveNow = jest.fn(async () => undefined);
jest.mock("../../../src/hub-link/hub-follow.js", () => ({
  followHubMoveNow,
}));

describe("issue 2461: Den checks for a move on its sync tick", () => {
  it("asks once per tick", async () => {
    const { startProjectSync } =
      await import("../../../src/ui/server/hub-sync-service.js");
    jest.useFakeTimers();
    try {
      startProjectSync(5);
      await jest.advanceTimersByTimeAsync(5000);
      for (let i = 0; i < 50 && !followHubMoveNow.mock.calls.length; i++)
        await jest.advanceTimersByTimeAsync(1);
      expect(followHubMoveNow).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });
});
