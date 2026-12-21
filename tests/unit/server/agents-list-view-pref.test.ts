import { describe, expect, it } from "@jest/globals";
import type { UserConfig } from "../../../src/shared/den-config.js";
import {
  agentPrefs,
  patchAgentPrefs,
  agentsListView,
  patchAgentsListView,
} from "../../../src/ui/server/agents-layout-pref.js";

describe("agents.list_view (#2546)", () => {
  it("unset or hand-broken: null, so the page keeps its own", () => {
    expect(agentsListView({})).toBeNull();
    for (const bad of ["group", 3, null, "Mine"])
      expect(
        agentsListView({ agents: { list_view: bad } } as UserConfig),
      ).toBeNull();
  });

  it("set: need, project or mine; null clears it, and an empty agents block goes", () => {
    const u: UserConfig = { agents: { layout: "tabs" } };
    expect(patchAgentsListView(u, "mine")).toEqual({ ok: true });
    expect(agentsListView(u)).toBe("mine");
    expect(patchAgentsListView(u, null)).toEqual({ ok: true });
    expect(u.agents).toEqual({ layout: "tabs" });
    const v: UserConfig = {};
    patchAgentsListView(v, "project");
    patchAgentsListView(v, null);
    expect(v.agents).toBeUndefined();
  });

  it("anything else is refused, naming the choices", () => {
    for (const bad of ["group", "", 1, true])
      expect(patchAgentsListView({}, bad)).toEqual({
        ok: false,
        error:
          'agents_list_view must be one of "need", "project", "mine", or null',
      });
  });
});

describe("Unpin all and Reset my order (#2546)", () => {
  const user = (): UserConfig =>
    ({
      agents: { pins: ["ada", "bo"], mine: ["cy"], layout: "tabs" },
    }) as UserConfig;

  it("counts what is pinned and placed", () => {
    expect(agentPrefs(user())).toMatchObject({
      agents_pins_count: 2,
      agents_mine_count: 1,
    });
  });

  it("null clears one of them and leaves the rest", () => {
    const u = user();
    expect(patchAgentPrefs(u, { agents_pins: null })).toEqual({ ok: true });
    expect(u.agents).toEqual({ mine: ["cy"], layout: "tabs" });
    expect(patchAgentPrefs(u, { agents_mine: null })).toEqual({ ok: true });
    expect(u.agents).toEqual({ layout: "tabs" });
  });

  it("anything but null is refused", () => {
    for (const body of [{ agents_pins: ["x"] }, { agents_mine: false }]) {
      const u = user();
      expect(patchAgentPrefs(u, body).ok).toBe(false);
      expect(u.agents).toEqual(user().agents);
    }
  });
});
