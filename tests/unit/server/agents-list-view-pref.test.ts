import { describe, expect, it } from "@jest/globals";
import type { UserConfig } from "../../../src/shared/den-config.js";
import {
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
        error: 'agents_list_view must be one of "need", "project", "mine", or null',
      });
  });
});
