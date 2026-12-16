import { describe, expect, it } from "@jest/globals";
import { Readable } from "stream";
import { startBody } from "../../../src/agents/agent-route-base.js";
import { checkSkillsOff } from "../../../src/agents/skills-at-launch.js";

const asked = (body: unknown) =>
  startBody(
    Object.assign(Readable.from([JSON.stringify(body)]), {
      headers: {},
    }) as never,
  );

describe("2763: skillsOff in a start request", () => {
  it("takes a list of pack:name ids, once each", () => {
    expect(checkSkillsOff(["acme:a", "acme:a", "acme:b"])).toEqual([
      "acme:a",
      "acme:b",
    ]);
    expect(checkSkillsOff(undefined)).toBeUndefined();
  });

  it.each([
    ["not a list", "acme:a"],
    ["a number in the list", ["acme:a", 3]],
    ["an id with no pack", ["a"]],
    ["an id with a path in it", ["acme:../a"]],
    ["an upper-case id", ["Acme:a"]],
  ])("refuses %s", (_what, value) => {
    expect(() => checkSkillsOff(value)).toThrow();
  });

  it("a start with a bad value is refused, with a usage error", async () => {
    await expect(
      asked({ persona: "planner", skillsOff: "acme:a" }),
    ).rejects.toMatchObject({ usage: true });
    await expect(
      asked({ persona: "planner", skillsOff: ["nope"] }),
    ).rejects.toMatchObject({ usage: true });
  });

  it("a start with a good list carries it", async () => {
    await expect(
      asked({ persona: "planner", skillsOff: ["acme:a"] }),
    ).resolves.toMatchObject({ skillsOff: ["acme:a"] });
  });
});
