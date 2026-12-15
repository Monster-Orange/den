import { describe, expect, it, jest } from "@jest/globals";
import { closedIfItThrows } from "./nav-inventory-helpers.js";

function fakeContext(closeFails = false) {
  return {
    unrouteAll: jest.fn(async () => undefined),
    close: jest.fn(async () => {
      if (closeFails) throw new Error("close failed");
    }),
  };
}

describe("a browser context the nav inventory opened", () => {
  it("is closed when getting the page ready throws, and the error is the page's", async () => {
    const ctx = fakeContext();
    const err = new Error("page not ready");
    await expect(
      closedIfItThrows(ctx, async () => {
        throw err;
      }),
    ).rejects.toBe(err);
    expect(ctx.close).toHaveBeenCalledTimes(1);
  });

  it("is left open for the caller when the page is ready", async () => {
    const ctx = fakeContext();
    await expect(closedIfItThrows(ctx, async () => 7)).resolves.toBe(7);
    expect(ctx.close).not.toHaveBeenCalled();
  });

  it("a close that fails does not hide the page's error", async () => {
    const ctx = fakeContext(true);
    const err = new Error("page not ready");
    await expect(
      closedIfItThrows(ctx, async () => {
        throw err;
      }),
    ).rejects.toBe(err);
  });
});
