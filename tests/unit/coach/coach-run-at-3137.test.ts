import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { catalogOf } from "../server/helpers/en-catalog.js";
import * as yaml from "yaml";
import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import {
  COACH_DEFAULTS,
  checkCoachConfig,
  userCoach,
} from "../../../src/coach/settings.js";
import { patchCoachPrefs } from "../../../src/ui/server/agents-layout-pref.js";
import { DEN_SETTINGS } from "../../../src/settings/ui/settings-registry.js";
import {
  runSettingChange,
  settingKind,
  type SettingChangeDeps,
} from "../../../src/ui/cli/setting-change.js";
import type { DenConfig, UserConfig } from "../../../src/shared/den-config.js";

describe("issue 3137: agents.coach.run_at, the daily run's local time", () => {
  it("defaults to 06:00", () => {
    expect(COACH_DEFAULTS.run_at).toBe("06:00");
    expect(checkCoachConfig(undefined).run_at).toBe("06:00");
    expect(checkCoachConfig({}).run_at).toBe("06:00");
  });

  it("takes HH:MM", () => {
    for (const v of ["00:00", "07:30", "23:59"])
      expect([v, checkCoachConfig({ run_at: v }).run_at]).toEqual([v, v]);
  });

  it("refuses anything else", () => {
    for (const v of [
      "7:30",
      "24:00",
      "06:60",
      "noon",
      "06:00:00",
      600,
      null,
      true,
    ])
      expect(() => checkCoachConfig({ run_at: v })).toThrow();
  });

  it("the person's own agents.coach.run_at wins over the Den's", () => {
    const den = checkCoachConfig({ run_at: "05:00" });
    expect(userCoach(den, { run_at: "08:15" }, false).run_at).toBe("08:15");
    expect(userCoach(den, {}, false).run_at).toBe("05:00");
  });

  it("saving coach.run_at writes agents.coach.run_at, keeps the rest, and null puts the default back", () => {
    const u: Record<string, unknown> = {
      agents: { coach: { enabled: false } },
    };
    expect(
      patchCoachPrefs(u as UserConfig, undefined, { run_at: "07:30" }).ok,
    ).toBe(true);
    expect(u.agents).toEqual({ coach: { enabled: false, run_at: "07:30" } });
    expect(
      patchCoachPrefs(u as UserConfig, undefined, { run_at: null }).ok,
    ).toBe(true);
    expect(u.agents).toEqual({ coach: { enabled: false } });
    expect(
      patchCoachPrefs(u as UserConfig, undefined, { run_at: "7am" }).ok,
    ).toBe(false);
  });

  it("Settings › Agents has a Coach run time row", async () => {
    const posted: unknown[] = [];
    const row = DEN_SETTINGS.find(
      (r: { id: string }) => r.id === "agents.coach_run_at",
    ) as {
      category: string;
      scope: string;
      keys: string[];
      control: { type: string };
      read: (ctx: unknown) => unknown;
      write: (v: unknown, ctx: unknown) => unknown;
    };
    expect(row).toBeDefined();
    expect([row.category, row.scope, row.keys]).toEqual([
      "agents",
      "user",
      ["coach.run_at"],
    ]);
    expect(row.read({ data: {} })).toBe("06:00");
    expect(row.read({ data: { coach: { run_at: "07:30" } } })).toBe("07:30");
    await row.write("07:30", { post: (b: unknown) => posted.push(b) });
    expect(posted).toEqual([{ coach: { run_at: "07:30" } }]);
  });

  it("its words are in English, Spanish and Japanese", () => {
    for (const lang of ["en", "es", "ja"]) {
      const cat = catalogOf(lang);
      for (const k of ["set.agents.coach_run_at", "set.agents.coach_run_at.d"])
        expect([lang, k, cat[k] !== undefined]).toEqual([lang, k, true]);
    }
  });
});

describe("issue 3137: setting_change takes agents.coach.run_at", () => {
  let dir = "";
  const deps = (): SettingChangeDeps => ({
    userFile: path.join(dir, "config", "local", "user.yml"),
    backupDir: path.join(dir, "state", "settings-backups"),
    denConfig: () => ({}) as DenConfig,
    audit: () => {},
    now: () => "2026-12-18T08:00:00.000Z",
  });
  const read = () =>
    yaml.parse(fs.readFileSync(deps().userFile, "utf-8")) as Record<
      string,
      unknown
    >;
  const change = (value: unknown) =>
    runSettingChange(deps(), {
      key: "agents.coach.run_at",
      value,
      reason: "issue 3137",
    });
  beforeEach(() => {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-3137-")));
    fs.mkdirSync(path.dirname(deps().userFile), { recursive: true });
    fs.writeFileSync(deps().userFile, "editor: code\n");
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("HH:MM is written; null puts the default back; anything else is refused", () => {
    expect(change("07:30").ok).toBe(true);
    expect(read().agents).toEqual({ coach: { run_at: "07:30" } });
    expect(change(null).ok).toBe(true);
    expect(read()).toEqual({ editor: "code" });
    for (const v of ["7:30", "25:00", 7, true])
      expect([v, change(v).ok]).toEqual([v, false]);
  });

  it("changing it never widens what an agent may do", () => {
    for (const mode of ["personal", "strict"] as const)
      expect(settingKind("agents.coach.run_at", mode, "07:30").widens).toBe(
        false,
      );
  });
});
