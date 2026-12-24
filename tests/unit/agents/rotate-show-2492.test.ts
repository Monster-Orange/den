import { afterEach, describe, expect, it } from "@jest/globals";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  ROTATE_KEYS,
  setRotateValue,
} from "../../../src/shared/agents/rotate-settings.js";
import { redactSecrets, REDACTED } from "../../../src/secrets/redact.js";
import { cleanupRigs, rig, type Rig } from "./helpers/rig.js";

afterEach(cleanupRigs);

async function shown(r: Rig, ...extra: string[]): Promise<string> {
  expect(
    await cmdAgents(["start", "-w", "north", "--persona", "planner"], r.deps),
  ).toBe(0);
  setRotateValue(
    r.stateDir,
    "agent",
    "planner",
    "after_context_tokens",
    90_000,
  );
  setRotateValue(r.stateDir, "install", undefined, "daily_hour", 4);
  r.out.length = 0;
  expect(
    await cmdAgents(["rotate", "planner", "--show", ...extra], r.deps),
  ).toBe(0);
  return r.out.join("\n");
}

describe("agents rotate --show (issue 2492)", () => {
  it("gives every rotation key with its value and source as JSON", async () => {
    const out = JSON.parse(await shown(await rig(), "--json")) as {
      agent: string;
      settings: Record<string, { value: unknown; from: string }>;
    };
    expect(out.agent).toBe("planner");
    expect(Object.keys(out.settings)).toEqual([...ROTATE_KEYS]);
    expect(out.settings.after_context_tokens.value).toBe(90_000);
    expect(out.settings.daily_hour.value).toBe(4);
    for (const k of ROTATE_KEYS) expect(out.settings[k].from).toBeTruthy();
    expect(out.settings.after_context_tokens.from).not.toBe(
      out.settings.on_due.from,
    );
  });

  it("names every rotation key in the plain output", async () => {
    const out = await shown(await rig());
    for (const k of ROTATE_KEYS) expect(out).toContain(k);
  });
});

describe("redaction and rotation keys (issue 2492)", () => {
  it.each(["150000", '"never"'])(
    "keeps the value %s of a rotation key",
    (value) => {
      const line = `rotation agent x after_context_tokens = ${value}`;
      expect(redactSecrets(line)).toBe(line);
    },
  );

  it.each([
    "api_token=s3cr3t-value",
    "x_after_context_tokens=s3cr3t-value",
    "after_context_tokens=s3cr3t-value",
  ])("still redacts %s", (line) => {
    expect(redactSecrets(line)).toContain(REDACTED);
    expect(redactSecrets(line)).not.toContain("s3cr3t");
  });
});
