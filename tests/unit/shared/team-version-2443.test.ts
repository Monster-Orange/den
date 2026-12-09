import { describe, expect, it } from "@jest/globals";
import { readServerAgentConfig } from "../../../src/shared/den-config.js";
import {
  patchSelfUpdate,
  patchTeamVersion,
  patchUpdatePrefs,
} from "../../../src/updates/pin-commit-setting.js";
import {
  settingChangeKeys,
  settingKind,
} from "../../../src/ui/cli/setting-change.js";

const mode = (user?: unknown) =>
  readServerAgentConfig(
    {} as never,
    undefined,
    user === undefined ? {} : { server_agent: { team_version: user } },
    null,
  ).teamVersion;

describe("server_agent.team_version (issue 2443)", () => {
  it("defaults to ask; notify, ask, auto and off are the four", () => {
    expect(mode()).toBe("ask");
    for (const v of ["notify", "ask", "auto", "off"]) expect(mode(v)).toBe(v);
    expect(() => mode("always")).toThrow(/server_agent\.team_version/);
  });

  it("is written per person: set, change, and null clears it", () => {
    const user: { server_agent?: unknown } = {};
    expect(patchTeamVersion(user, "auto")).toEqual({ ok: true });
    expect(user.server_agent).toEqual({ team_version: "auto" });
    expect(patchTeamVersion(user, null)).toEqual({ ok: true });
    expect(user.server_agent).toBeUndefined();
    expect(patchTeamVersion(user, "sometimes")).toMatchObject({ ok: false });
    expect(patchUpdatePrefs(user, undefined, undefined, "off")).toEqual({
      ok: true,
    });
    expect(user.server_agent).toEqual({ team_version: "off" });
  });

  it("is a setting an agent may ask for, and asks as widening", () => {
    expect(settingChangeKeys()).toContain("server_agent.team_version");
    expect(settingKind("server_agent.team_version")).toEqual(
      expect.objectContaining({ widens: true }),
    );
  });
});

describe("server_agent.self_update patch (moved out of the handler)", () => {
  it("ask, auto, null clears to ask, anything else is refused; the from marker goes", () => {
    const user: { server_agent?: unknown } = {
      server_agent: { self_update: "ask", self_update_from: "org" },
    };
    expect(patchSelfUpdate(user, "auto")).toEqual({ ok: true });
    expect(user.server_agent).toEqual({ self_update: "auto" });
    expect(patchSelfUpdate(user, null)).toEqual({ ok: true });
    expect(user.server_agent).toEqual({ self_update: "ask" });
    expect(patchSelfUpdate(user, "never")).toMatchObject({ ok: false });
    expect(patchSelfUpdate(user, undefined)).toEqual({ ok: true });
  });
});
