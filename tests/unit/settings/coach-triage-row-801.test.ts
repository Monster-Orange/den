import { describe, expect, it, jest } from "@jest/globals";
import { patchCoachPrefs } from "../../../src/ui/server/agents-layout-pref.js";
import { COACH_ROWS } from "../../../src/settings/ui/settings-rows-coach.js";

const at = (id: string) => COACH_ROWS.findIndex((r) => r.id === id);
const row = () => COACH_ROWS[at("agents.coach_triage")]!;

describe("issue 801: the Settings row for the daily triage", () => {
  it("sits just below the run time", () => {
    expect(at("agents.coach_triage")).toBe(at("agents.coach_run_at") + 1);
  });

  it("is off unless the key is true", () => {
    for (const data of [{}, { coach: {} }, { coach: { triage: false } }])
      expect(row().read({ data } as never)).toBe(false);
    expect(row().read({ data: { coach: { triage: true } } } as never)).toBe(
      true,
    );
  });

  it("saves coach.triage as a boolean", () => {
    const post = jest.fn();
    (row() as { write: (v: unknown, c: unknown) => void }).write(true, {
      post,
    });
    expect(post).toHaveBeenCalledWith({ coach: { triage: true } });
  });

  it("the server saves what the row sends", () => {
    const user: { agents?: { coach?: { triage?: boolean } } } = {};
    for (const triage of [true, false]) {
      expect(patchCoachPrefs(user as never, undefined, { triage })).toEqual({
        ok: true,
      });
      expect(user.agents?.coach?.triage).toBe(triage);
    }
    expect(
      patchCoachPrefs(user as never, undefined, { triage: "yes" }).ok,
    ).toBe(false);
  });
});
