import { describe, expect, it } from "@jest/globals";
import {
  checkRotateValue,
  resolveRotate,
  type RotateSubject,
} from "../../../src/shared/agents/rotate-settings.js";
import {
  standingTriggerDue,
  type RotationState,
} from "../../../src/shared/agents/rotation.js";

const lead: RotateSubject = {
  agent: "a1",
  persona: "lead",
  workspace: "w",
  standing: true,
};
const worker: RotateSubject = { ...lead, agent: "a2", standing: false };

describe("standing rotation settings", () => {
  it("context size defaults to 150000 and the daily hour to off", () => {
    const r = resolveRotate(lead, {}, undefined);
    expect(r.afterContextTokens).toBe(150000);
    expect(r.dailyHour).toBe(-1);
  });

  it("a worker never rotates on size or hour", () => {
    const r = resolveRotate(
      worker,
      { install: { after_context_tokens: 100000, daily_hour: 4 } },
      undefined,
    );
    expect(r.afterContextTokens).toBe(0);
    expect(r.dailyHour).toBe(-1);
  });

  it("validates the two keys", () => {
    expect(checkRotateValue("after_context_tokens", 150000)).toBeNull();
    expect(checkRotateValue("after_context_tokens", "never")).toBeNull();
    expect(checkRotateValue("after_context_tokens", 10)).not.toBeNull();
    expect(checkRotateValue("daily_hour", 4)).toBeNull();
    expect(checkRotateValue("daily_hour", "off")).toBeNull();
    expect(checkRotateValue("daily_hour", 24)).not.toBeNull();
  });
});

describe("standingTriggerDue", () => {
  const state: RotationState = { compactions: 0, after: 3 };
  const base = {
    tokens: 0,
    afterContextTokens: 150000,
    dailyHour: -1,
    now: new Date("2026-12-09T10:00:00Z"),
    timeZone: "UTC",
    sessionStartedAt: "2026-12-09T08:00:00Z",
  };

  it("fires context when tokens pass the limit", () => {
    expect(standingTriggerDue(state, { ...base, tokens: 150001 })).toBe(
      "context",
    );
    expect(standingTriggerDue(state, { ...base, tokens: 149999 })).toBe(
      undefined,
    );
  });

  it("fires daily once the hour has passed since the session started", () => {
    expect(
      standingTriggerDue(state, {
        ...base,
        dailyHour: 9,
        sessionStartedAt: "2026-12-08T20:00:00Z",
      }),
    ).toBe("daily");
    expect(
      standingTriggerDue(state, {
        ...base,
        dailyHour: 9,
        sessionStartedAt: "2026-12-09T09:30:00Z",
      }),
    ).toBe(undefined);
  });

  it("does nothing when both are off", () => {
    expect(
      standingTriggerDue(state, { ...base, tokens: 9e9, afterContextTokens: 0 }),
    ).toBe(undefined);
  });
});
