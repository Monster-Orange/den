import { describe, expect, it } from "@jest/globals";
import { readAgentsConfig } from "../../../src/shared/den-config.js";
import {
  agentKeyInForce,
  resolveAgentSigning,
} from "../../../src/shared/agents/git-signing.js";

const ORG_KEY = "/org/agents_key";
const MINE = "/me/own_key";
const org = (git: Record<string, unknown>) => ({ agents: { git } }) as never;
const user = (git: Record<string, unknown>) => ({ agents: { git } }) as never;
const noEnsure = () => {
  throw new Error("a new key was made");
};
const inForce = (git: ReturnType<typeof readAgentsConfig>["git"]) =>
  resolveAgentSigning({
    git,
    stateDir: "/nowhere",
    cwd: "/nowhere",
    ensure: noEnsure,
  });

describe("issue 2868: user.yml's agents.git merges into the org's, key by key", () => {
  it("1: org signing_key stays when user.yml sets only email, only name, or both", () => {
    for (const mine of [
      { email: "me@example.invalid" },
      { name: "Me" },
      { name: "Me", email: "me@example.invalid" },
    ]) {
      const g = readAgentsConfig(org({ signing_key: ORG_KEY }), user(mine)).git;
      expect(g?.signingKey).toBe(ORG_KEY);
      expect(g?.email).toBe((mine as { email?: string }).email);
      expect(g?.name).toBe((mine as { name?: string }).name);
      expect(inForce(g)).toEqual({ signingKey: ORG_KEY, source: "setting" });
    }
  });

  it("2: saving or clearing name or email never changes the key or makes a new one", () => {
    const o = org({ signing_key: ORG_KEY });
    const saved = readAgentsConfig(o, user({ email: "a@example.invalid" })).git;
    const cleared = readAgentsConfig(o, user({})).git;
    const gone = readAgentsConfig(o, {}).git;
    for (const g of [saved, cleared, gone])
      expect(inForce(g)?.signingKey).toBe(ORG_KEY);
    expect(agentKeyInForce(saved, "/nowhere/state")?.signingKey).toBe(ORG_KEY);
  });

  it("3: user.yml's own signing_key, or signing: off, still wins over the org", () => {
    const o = org({ signing_key: ORG_KEY, email: "org@example.invalid" });
    const own = readAgentsConfig(o, user({ signing_key: MINE })).git;
    expect(own?.signingKey).toBe(MINE);
    expect(own?.email).toBe("org@example.invalid");
    const off = readAgentsConfig(o, user({ signing: "off" })).git;
    expect(off?.off).toBe(true);
    expect(inForce(off)).toBeUndefined();
    const offOverKeyed = readAgentsConfig(
      org({ signing: "off" }),
      user({ signing_key: MINE }),
    ).git;
    expect(inForce(offOverKeyed)?.signingKey).toBe(MINE);
  });

  it("4: org signing: off stays off when user.yml sets only a name or email", () => {
    for (const mine of [{ name: "Me" }, { email: "me@example.invalid" }]) {
      const g = readAgentsConfig(org({ signing: "off" }), user(mine)).git;
      expect(g?.off).toBe(true);
      expect(inForce(g)).toBeUndefined();
    }
  });

  it("5: a user.yml with only grants or sandbox is an agent called git, not a git block", () => {
    const g = readAgentsConfig(
      org({ signing_key: ORG_KEY }),
      user({ grants: ["north"] }),
    ).git;
    expect(g).toEqual({ signingKey: ORG_KEY });
  });

  it("3b: user.yml's signing: on wins over the org's signing: off", () => {
    const g = readAgentsConfig(
      org({ signing: "off" }),
      user({ signing: "on", name: "Me" }),
    ).git;
    expect(g?.off).toBeUndefined();
    expect(g?.name).toBe("Me");
    const keyed = readAgentsConfig(
      org({ signing: "off", signing_key: ORG_KEY }),
      user({ signing: true }),
    ).git;
    expect(keyed?.off).toBeUndefined();
    expect(keyed?.signingKey).toBe(ORG_KEY);
  });
});
