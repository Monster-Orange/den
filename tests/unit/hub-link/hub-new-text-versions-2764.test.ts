import { describe, expect, it } from "@jest/globals";
import {
  HUB_FIELD_KEYS,
  hubDeliveryData,
  newTextVersionsMode,
  patchHubDeliveryPrefs,
  patchHubNewTextVersions,
} from "../../../src/hub-link/hub-loop.js";

describe("2764: hub.new_text_versions", () => {
  it("is auto until the person says ask", () => {
    expect(newTextVersionsMode({})).toBe("auto");
    expect(newTextVersionsMode({ hub: { new_text_versions: "ask" } })).toBe(
      "ask",
    );
    expect(newTextVersionsMode({ hub: { new_text_versions: "x" } })).toBe(
      "auto",
    );
    expect(hubDeliveryData({}).hub_new_text_versions).toBe("auto");
  });

  it("ask is stored, auto and null remove the key", () => {
    const u: Record<string, unknown> = {};
    expect(patchHubNewTextVersions(u, "ask")).toEqual({ ok: true });
    expect(u).toEqual({ hub: { new_text_versions: "ask" } });
    expect(patchHubNewTextVersions(u, "auto")).toEqual({ ok: true });
    expect(u).toEqual({});
    patchHubNewTextVersions(u, "ask");
    expect(patchHubNewTextVersions(u, null)).toEqual({ ok: true });
    expect(u).toEqual({});
  });

  it("refuses anything else", () => {
    const u: Record<string, unknown> = {};
    expect(patchHubNewTextVersions(u, "on").ok).toBe(false);
    expect(patchHubNewTextVersions(u, true).ok).toBe(false);
  });

  it("is set with the other Hub preferences and by its config key", () => {
    const u: Record<string, unknown> = {};
    expect(patchHubDeliveryPrefs(u, { hub_new_text_versions: "ask" })).toEqual({
      ok: true,
    });
    expect(newTextVersionsMode(u)).toBe("ask");
    expect(HUB_FIELD_KEYS.map((k) => k.key)).toContain("hub.new_text_versions");
  });
});
