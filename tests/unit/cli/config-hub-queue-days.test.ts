import { describe, expect, it } from "@jest/globals";
import {
  configKeyNames,
  patchConfigKey,
} from "../../../src/ui/cli/config-command.js";

describe("config: the hub queue days key", () => {
  it("is a known key", () => {
    expect(configKeyNames()).toContain("hub.delivery_max_queue_days");
  });

  it("sets, refuses out of range, and removes", () => {
    const user: Record<string, unknown> = {};
    expect(patchConfigKey(user, "hub.delivery_max_queue_days", 3)).toEqual({
      ok: true,
    });
    expect(user.hub).toEqual({ delivery_max_queue_days: 3 });
    const bad = patchConfigKey(user, "hub.delivery_max_queue_days", 0);
    expect(bad.ok).toBe(false);
    expect(user.hub).toEqual({ delivery_max_queue_days: 3 });
    expect(patchConfigKey(user, "hub.delivery_max_queue_days", null)).toEqual({
      ok: true,
    });
    expect(user.hub).toBeUndefined();
  });
});
