import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { coachChangeRefusal } from "../../../src/ui/server/agents-layout-pref.js";
import {
  PERSON_ONLY_SETTINGS,
  SETTINGS_ANYONE,
} from "../../../src/shared/settings-cli-rows.js";

const AGENT = true;
const PERSON = false;

describe("issue 801: an agent turns the Coach on or off, only a person changes its judge", () => {
  it("coach is anyone's field, not a person's", () => {
    expect(Object.keys(SETTINGS_ANYONE)).toContain("coach");
    expect(PERSON_ONLY_SETTINGS as readonly string[]).not.toContain("coach");
  });

  it("an agent's on or off is accepted", () => {
    expect(coachChangeRefusal({ enabled: false }, AGENT)).toBeNull();
    expect(coachChangeRefusal({ enabled: true }, AGENT)).toBeNull();
    expect(coachChangeRefusal({ enabled: null }, AGENT)).toBeNull();
  });

  it("an agent's judge change is refused, alone or with on or off", () => {
    expect(coachChangeRefusal({ judge: { enabled: true } }, AGENT)).toBe(
      "only a person can change the Coach's judge",
    );
    expect(
      coachChangeRefusal({ enabled: true, judge: { model: "x" } }, AGENT),
    ).toBe("only a person can change the Coach's judge");
  });

  it("a person's change is not refused here", () => {
    expect(coachChangeRefusal({ judge: { enabled: true } }, PERSON)).toBeNull();
    expect(coachChangeRefusal({ enabled: false }, PERSON)).toBeNull();
  });

  it("the settings route refuses it with 403 before it writes", () => {
    const src = fs.readFileSync(
      path.join(__dirname, "../../../src/ui/server/index.ts"),
      "utf-8",
    );
    const refuse = src.indexOf(
      "coachChangeRefusal(body.coach, notAPersonOf(req))",
    );
    const write = src.indexOf(
      "patchCoachPrefs(user, body.coach_counts, body.coach)",
    );
    expect(refuse).toBeGreaterThan(0);
    expect(refuse).toBeLessThan(write);
  });
});
