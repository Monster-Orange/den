import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { PERSON_ONLY_SETTINGS } from "../../../src/shared/settings-cli-rows.js";
import {
  SETTINGS_ANYONE,
  personOnlyFields,
} from "../../../src/shared/settings-who.js";

const NOT_FIXTURE = false;

describe("issue 801: an agent turns the Coach on or off, only a person changes its judge", () => {
  it("coach is anyone's field, not a person's", () => {
    expect(Object.keys(SETTINGS_ANYONE)).toContain("coach");
    expect(PERSON_ONLY_SETTINGS as readonly string[]).not.toContain("coach");
  });

  it("turning the Coach on or off needs no person", () => {
    for (const enabled of [true, false, null])
      expect(personOnlyFields({ coach: { enabled } }, NOT_FIXTURE)).toEqual([]);
  });

  it("a judge change needs a person, alone or with on or off", () => {
    expect(
      personOnlyFields({ coach: { judge: { enabled: true } } }, NOT_FIXTURE),
    ).toEqual(["coach.judge"]);
    expect(
      personOnlyFields(
        { coach: { enabled: true, judge: { model: "x" } } },
        NOT_FIXTURE,
      ),
    ).toEqual(["coach.judge"]);
  });

  it("the other person-only fields still need a person", () => {
    expect(
      personOnlyFields({ editor: "x", language: "es" }, NOT_FIXTURE),
    ).toEqual(["editor"]);
  });

  it("the settings route refuses a non-person's person-only fields with 403 before it writes", () => {
    const src = fs.readFileSync(
      path.join(__dirname, "../../../src/ui/server/index.ts"),
      "utf-8",
    );
    const fields = src.indexOf("personOnlyFields(body, fixture)");
    const refuse = src.indexOf("if (personOnly.length && notAPersonOf(req))");
    const write = src.indexOf(
      "patchCoachPrefs(user, body.coach_counts, body.coach)",
    );
    expect(fields).toBeGreaterThan(0);
    expect(refuse).toBeGreaterThan(fields);
    expect(refuse).toBeLessThan(write);
  });
});
