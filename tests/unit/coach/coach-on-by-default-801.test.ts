import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import {
  COACH_DEFAULTS,
  COACH_ROW,
  COACH_SETTINGS_LINK,
  JUDGE_DEFAULTS,
  checkCoachConfig,
} from "../../../src/coach/settings.js";
import { patchCoachPrefs } from "../../../src/ui/server/agents-layout-pref.js";
import { DEN_SETTINGS } from "../../../src/settings/ui/settings-registry.js";
import {
  readAgentsConfig,
  type DenConfig,
  type UserConfig,
} from "../../../src/shared/den-config.js";

const bare = { environments: [] } as unknown as DenConfig;

describe("issue 801: the read-only Coach is on by default", () => {
  it("the default is on", () => {
    expect(COACH_DEFAULTS.enabled).toBe(true);
  });

  it("no coach settings, or an empty map, reads as on", () => {
    expect(checkCoachConfig(undefined).enabled).toBe(true);
    expect(checkCoachConfig(null).enabled).toBe(true);
    expect(checkCoachConfig({}).enabled).toBe(true);
  });

  it("a Den with no coach settings reports the Coach on", () => {
    expect(readAgentsConfig(bare, {} as UserConfig).coach?.enabled).toBe(true);
  });

  it("enabled: false still turns it off", () => {
    expect(checkCoachConfig({ enabled: false }).enabled).toBe(false);
    expect(
      readAgentsConfig(
        {
          environments: [],
          agents: { coach: { enabled: false } },
        } as unknown as DenConfig,
        {} as UserConfig,
      ).coach?.enabled,
    ).toBe(false);
  });

  it("the judge stays off by default", () => {
    expect(JUDGE_DEFAULTS.enabled).toBe(false);
    expect(checkCoachConfig(undefined).judge.enabled).toBe(false);
    expect(readAgentsConfig(bare, {} as UserConfig).coach?.judge.enabled).toBe(
      false,
    );
  });
});

describe("issue 801: a person turns the Coach on or off in Settings", () => {
  const user = (coach: unknown) =>
    ({ agents: { coach } }) as unknown as UserConfig;

  it("user.yml's agents.coach.enabled wins over the Den's", () => {
    const off = {
      environments: [],
      agents: { coach: { enabled: false } },
    } as unknown as DenConfig;
    expect(readAgentsConfig(off, user({ enabled: true })).coach?.enabled).toBe(
      true,
    );
    expect(
      readAgentsConfig(bare, user({ enabled: false })).coach?.enabled,
    ).toBe(false);
  });

  it("saving coach.enabled writes agents.coach.enabled and keeps the judge", () => {
    const u: Record<string, unknown> = {
      agents: { coach: { judge: { enabled: true } } },
    };
    expect(
      patchCoachPrefs(u as UserConfig, undefined, { enabled: false }).ok,
    ).toBe(true);
    expect(u.agents).toEqual({
      coach: { enabled: false, judge: { enabled: true } },
    });
    expect(
      patchCoachPrefs(u as UserConfig, undefined, { enabled: null }).ok,
    ).toBe(true);
    expect(u.agents).toEqual({ coach: { judge: { enabled: true } } });
    expect(
      patchCoachPrefs(u as UserConfig, undefined, { enabled: "yes" }).ok,
    ).toBe(false);
    expect(patchCoachPrefs(u as UserConfig, undefined, { other: 1 }).ok).toBe(
      false,
    );
  });

  it("Settings › Agents has a Coach on/off row", async () => {
    const posted: unknown[] = [];
    const row = DEN_SETTINGS.find(
      (r: { id: string }) => r.id === COACH_ROW,
    ) as {
      category: string;
      scope: string;
      keys: string[];
      control: { type: string };
      read: (ctx: unknown) => unknown;
      write: (v: unknown, ctx: unknown) => unknown;
    };
    expect(row).toBeDefined();
    expect([row.category, row.scope, row.control.type, row.keys]).toEqual([
      "agents",
      "user",
      "toggle",
      ["coach.enabled"],
    ]);
    expect(row.read({ data: {} })).toBe(true);
    expect(row.read({ data: { coach: { enabled: false } } })).toBe(false);
    await row.write(false, { post: (b: unknown) => posted.push(b) });
    expect(posted).toEqual([{ coach: { enabled: false } }]);
  });

  it("its words are in English, Spanish and Japanese", () => {
    for (const f of [
      "src/ui/server/public/i18n/en.js",
      "src/ui/server/public/i18n/es.js",
      "src/ui/server/public/i18n/ja.js",
    ]) {
      const text = fs.readFileSync(path.join(process.cwd(), f), "utf-8");
      expect([f, text.includes(`"set.${COACH_ROW}":`)]).toEqual([f, true]);
      expect([f, text.includes(`"set.${COACH_ROW}.d":`)]).toEqual([f, true]);
    }
  });

  it("every pointer leads to that row, with no config key", () => {
    const read = (f: string) =>
      fs.readFileSync(path.join(process.cwd(), f), "utf-8");
    expect(read("src/coach/ui/coach-tab.js")).toContain(
      `href="${COACH_SETTINGS_LINK}"`,
    );
    expect(COACH_SETTINGS_LINK).toBe(`/settings#${COACH_ROW}`);
    for (const f of ["src/coach/coach-routes.ts", "src/coach/coach-command.ts"])
      expect([f, read(f).includes("agents.coach.enabled")]).toEqual([f, false]);
    for (const f of [
      "src/ui/server/public/i18n/en.js",
      "src/ui/server/public/i18n/es.js",
      "src/ui/server/public/i18n/ja.js",
    ]) {
      const how = /"co\.off\.how":\s*"([^"]*)"/.exec(read(f))?.[1] ?? "";
      expect([f, how.length > 0, how.includes("agents.coach")]).toEqual([
        f,
        true,
        false,
      ]);
    }
  });
});
