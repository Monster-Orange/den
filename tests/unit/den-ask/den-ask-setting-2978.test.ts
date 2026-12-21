import { describe, expect, it } from "@jest/globals";
import {
  DEN_ASK_DOCS_LINK,
  acceptDenAsks,
} from "../../../src/shared/den-ask/accept.js";
import { patchCliRows } from "../../../src/shared/settings-cli-rows.js";
import { DEN_SETTINGS } from "../../../src/settings/ui/settings-registry.js";
import { settingKind } from "../../../src/ui/cli/setting-change.js";

describe("issue 2978: agents.accept_den_asks", () => {
  it("is on unless the setting is false", () => {
    expect(acceptDenAsks(null)).toBe(true);
    expect(acceptDenAsks({})).toBe(true);
    expect(acceptDenAsks({ agents: {} })).toBe(true);
    expect(acceptDenAsks({ agents: { accept_den_asks: true } })).toBe(true);
    expect(acceptDenAsks({ agents: { accept_den_asks: "no" } })).toBe(true);
    expect(acceptDenAsks({ agents: { accept_den_asks: false } })).toBe(false);
  });

  it("is documented at a link on the project's docs", () => {
    expect(DEN_ASK_DOCS_LINK).toMatch(/\/docs\/den-ask\.md$/);
  });

  it("is a config setting only: no Settings row, and it saves to user.yml and clears with null", () => {
    expect(
      (DEN_SETTINGS as { keys?: string[] }[]).filter((r) =>
        r.keys?.includes("accept_den_asks"),
      ),
    ).toEqual([]);
    const user: Record<string, unknown> = {};
    expect(patchCliRows(user, { accept_den_asks: false })).toEqual({
      ok: true,
    });
    expect((user.agents as Record<string, unknown>).accept_den_asks).toBe(
      false,
    );
    expect(acceptDenAsks(user)).toBe(false);
    expect(patchCliRows(user, { accept_den_asks: "yes" }).ok).toBe(false);
    patchCliRows(user, { accept_den_asks: null });
    expect(user.agents).toBeUndefined();
    expect(acceptDenAsks(user)).toBe(true);
  });

  for (const mode of ["personal", "strict"] as const)
    it(`${mode}: turning it on widens and needs the person; turning it off doesn't`, () => {
      expect(
        settingKind("agents.accept_den_asks", mode, true, false).widens,
      ).toBe(true);
      expect(settingKind("agents.accept_den_asks", mode, true).widens).toBe(
        true,
      );
      expect(
        settingKind("agents.accept_den_asks", mode, false, true).widens,
      ).toBe(false);
    });
});
