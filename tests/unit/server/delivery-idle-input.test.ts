import { describe, expect, it } from "@jest/globals";
import * as attention from "../../../src/notifications/attention.js";

const typingHeld = (
  why: Map<string, string>,
  approvals: string[],
): Set<string> | undefined =>
  (
    attention as {
      typingHeld?: (w: Map<string, string>, a: Iterable<string>) => Set<string>;
    }
  ).typingHeld?.(why, approvals);

describe("which agents Den won't type into", () => {
  const why = new Map([
    ["idle", "input"],
    ["prompt", "permission"],
    ["asking", "asked"],
  ]);

  it("an idle agent (waiting for input) takes deliveries", () => {
    expect(typingHeld(why, [])?.has("idle")).toBe(false);
  });

  it("a permission prompt or an ask_human question holds them", () => {
    const held = typingHeld(why, []);
    expect(held?.has("prompt")).toBe(true);
    expect(held?.has("asking")).toBe(true);
  });

  it("a held Allow holds them, even when its hook said input", () => {
    const held = typingHeld(why, ["agent:idle", "agent:other", "person:p"]);
    expect([...(held ?? [])].sort()).toEqual(
      ["asking", "idle", "other", "prompt"].sort(),
    );
  });
});

const deliveryHeld = (
  why: Map<string, string>,
  paused: string[] = [],
): Set<string> | undefined =>
  (
    attention as {
      deliveryHeld?: (
        w: Map<string, string>,
        p: Iterable<string>,
      ) => Set<string>;
    }
  ).deliveryHeld?.(why, paused);

describe("issue 701: which agents Hub deliveries wait for", () => {
  const why = new Map([
    ["idle", "input"],
    ["prompt", "permission"],
    ["asking", "asked"],
  ]);

  it("an agent that asked its person a question takes deliveries", () => {
    expect(deliveryHeld(why)?.has("asking")).toBe(false);
  });

  it("a permission prompt or a pause still holds them", () => {
    const held = deliveryHeld(why, ["paused"]);
    expect([...(held ?? [])].sort()).toEqual(["paused", "prompt"]);
  });

  it("issue 2790: a change waiting for Allow holds typing, not deliveries", () => {
    expect(typingHeld(why, ["agent:idle"])?.has("idle")).toBe(true);
    expect(deliveryHeld(why)?.has("idle")).toBe(false);
  });
});
