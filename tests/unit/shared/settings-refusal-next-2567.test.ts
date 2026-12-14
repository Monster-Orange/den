import { describe, expect, it } from "@jest/globals";
import {
  fitted,
  SETTINGS_LIMIT_BYTES,
  SETTINGS_TOO_LARGE,
} from "../../../src/shared/agents/settings-size.js";

const rules = (n: number) =>
  Array.from({ length: n }, (_, i) => `Read(/p/${"x".repeat(60)}/${i})`);

describe("a settings file refused for its size (issue 2567)", () => {
  const refusal = (allow: number, deny: number): string => {
    const text = JSON.stringify({
      permissions: { allow: rules(allow), deny: rules(deny) },
    });
    expect(Buffer.byteLength(text)).toBeGreaterThan(SETTINGS_LIMIT_BYTES);
    try {
      fitted({ files: { "/a/settings.json": text } });
    } catch (e) {
      return (e as Error).message;
    }
    return "";
  };

  it.each([
    [30_000, 7, "allow"],
    [9, 30_000, "deny"],
  ])("allow %i, deny %i: names the larger list", (allow, deny, largest) => {
    const message = refusal(allow, deny);
    expect(message.startsWith(SETTINGS_TOO_LARGE)).toBe(true);
    expect(message).toContain(`allow=${allow} deny=${deny} largest=${largest}`);
  });
});
