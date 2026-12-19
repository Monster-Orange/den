import { describe, expect, it } from "@jest/globals";
import { StepTimeout, namedStep, stepsWithin } from "./helpers/named-step.js";

describe("a browser test step that hangs says which step it was (issue 3096)", () => {
  it("passes the value of a step that finishes", async () => {
    expect(await namedStep("fast", async () => 7, { ms: 200 })).toBe(7);
  });

  it("fails a step that does not finish with its name, the limit and what the page showed", async () => {
    const err = await namedStep("tap more", () => new Promise<never>(() => undefined), {
      ms: 30,
      look: async () => "dialogs=1",
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StepTimeout);
    const e = err as StepTimeout;
    expect([e.step, e.ms, e.seen]).toEqual(["tap more", 30, "dialogs=1"]);
    expect(e.message.includes(e.step)).toBe(true);
    expect(e.message.includes(e.seen)).toBe(true);
  });

  it("still names the step when looking at the page fails", async () => {
    const err = await namedStep("step-keys", () => new Promise<never>(() => undefined), {
      ms: 30,
      look: async () => {
        throw new Error("page closed");
      },
    }).catch((e: unknown) => e);
    expect((err as StepTimeout).step).toBe("step-keys");
    expect((err as StepTimeout).seen).toBe("");
  });

  it("passes on the error of a step that fails by itself", async () => {
    const own = new Error("boom");
    expect(await namedStep("own", async () => Promise.reject(own), { ms: 200 }).catch((e: unknown) => e)).toBe(own);
  });

  it("cuts a late step short at the overall deadline and names it", async () => {
    const step = stepsWithin(120, { ms: 60_000, look: async () => "keys=0" });
    await step("first", () => new Promise((done) => setTimeout(done, 60)));
    const began = Date.now();
    const err = await step("late-step", () => new Promise<never>(() => undefined)).catch((e: unknown) => e);
    expect(Date.now() - began).toBeLessThan(2_000);
    expect(err).toBeInstanceOf(StepTimeout);
    const e = err as StepTimeout;
    expect([e.step, e.seen]).toEqual(["late-step", "keys=0"]);
    expect(e.ms).toBeLessThanOrEqual(120);
  });
});
