import { describe, expect, it } from "@jest/globals";
import { deviceLine } from "../../../src/settings/ui/settings-registry.js";
import {
  agentRefusal,
  type AgentPrincipal,
} from "../../../src/sign-in/request-guard.js";
import { enText } from "./helpers/en-catalog.js";

const now = Date.now();
const base = { name: "Chrome on macOS", createdAt: now, lastSeenAt: now };

describe("Linked devices: how a device signed in", () => {
  it("reads as a phrase for each way in", () => {
    const d = (via: string, login?: string) =>
      deviceLine({ ...base, via, login }, now).detail.split(" · ")[0];
    expect(d("github", "octo")).toBe("signed in with GitHub (@octo)");
    expect(d("code")).toBe(enText("set.ui.viaCode"));
    expect(d("link")).toBe(enText("set.ui.viaLink"));
    expect(d("claim")).toBe(enText("set.ui.viaClaim"));
  });
});

describe("an agent's refusal names the admin password, not a lock", () => {
  it("says what is a person's", () => {
    const p: AgentPrincipal = {
      kind: "agent",
      actor: "agent:planner",
      workspace: "north",
      grants: [],
      session: { name: "planner" },
    };
    const msg = agentRefusal(p, "POST", "/api/web/approve", "mutate" as never);
    expect(msg).toBe(
      "agent:planner can't use /api/web/approve: signing in, web.secret and the admin password are a person's.",
    );
    expect(msg).not.toMatch(/lock/);
  });
});
