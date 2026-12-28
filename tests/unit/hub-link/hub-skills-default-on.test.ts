import { describe, expect, it } from "@jest/globals";
import {
  hubDeliveryData,
  patchHubSkills,
  skillsFromHubOn,
} from "../../../src/hub-link/hub-loop.js";

describe("Skills from Hub is on unless the person turned it off", () => {
  it.each([
    ["no config", {}, true],
    ["a linked Hub, unset", { hub: { url: "https://hub.example.test" } }, true],
    ["set false", { hub: { skills: false } }, false],
    ["set true", { hub: { skills: true } }, true],
  ])("%s", (_name, user, on) => {
    expect(skillsFromHubOn(user)).toBe(on);
    expect(hubDeliveryData(user).hub_skills).toBe(on);
  });

  it.each([
    [false, false],
    [true, true],
    [null, true],
  ])("saving %s reads back as %s", (saved, on) => {
    const user: Record<string, unknown> = { hub: { skills: !on } };
    expect(patchHubSkills(user, saved)).toEqual({ ok: true });
    expect(skillsFromHubOn(user)).toBe(on);
  });
});
