import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as yaml from "yaml";
import {
  checkSettingChange,
  runSettingChange,
  settingKind,
  type SettingChangeDeps,
} from "../../../src/ui/cli/setting-change.js";
import type { DenConfig } from "../../../src/shared/den-config.js";

let dir = "";

const deps = (): SettingChangeDeps => ({
  userFile: path.join(dir, "config", "local", "user.yml"),
  backupDir: path.join(dir, "state", "settings-backups"),
  denConfig: () => ({}) as DenConfig,
  audit: () => {},
  now: () => "2026-12-04T08:00:00.000Z",
});

const USER = "editor: code\nagents:\n  max_concurrent: 4\n";
const read = () =>
  yaml.parse(fs.readFileSync(deps().userFile, "utf-8")) as Record<
    string,
    unknown
  >;
const change = (key: string, value: unknown) =>
  runSettingChange(deps(), { key, value, reason: "issue 2256" });

beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-2256-")));
  fs.mkdirSync(path.dirname(deps().userFile), { recursive: true });
  fs.writeFileSync(deps().userFile, USER);
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("issue 2256: setting_change takes agents.coach.enabled, the Settings row's key", () => {
  it("true or false is written, and only that key changes", () => {
    expect(change("agents.coach.enabled", true).ok).toBe(true);
    expect(read()).toEqual({
      editor: "code",
      agents: { max_concurrent: 4, coach: { enabled: true } },
    });
    expect(change("agents.coach.enabled", false).ok).toBe(true);
    expect(read().agents).toEqual({
      max_concurrent: 4,
      coach: { enabled: false },
    });
  });

  it("null puts Den's default back", () => {
    change("agents.coach.enabled", true);
    expect(change("agents.coach.enabled", null).ok).toBe(true);
    expect(read().agents).toEqual({ max_concurrent: 4 });
  });

  it("a value that isn't true, false or null is refused, and nothing is written", () => {
    for (const v of ["yes", 1, { on: true }])
      expect([v, change("agents.coach.enabled", v).ok]).toEqual([v, false]);
    expect(read()).toEqual(yaml.parse(USER));
  });

  it("other agents.coach keys stay refused", () => {
    for (const k of ["agents.coach.model", "agents.coach.counts"])
      expect([k, change(k, true).ok]).toEqual([k, false]);
    expect(read()).toEqual(yaml.parse(USER));
  });

  it("an agent turning the Coach on applies at once; turning it off waits for the person's Allow", () => {
    const ask = (value: unknown) => {
      fs.writeFileSync(
        deps().userFile,
        `${USER}  coach:\n    enabled: ${value === true ? "false" : "true"}\n`,
      );
      const c = checkSettingChange(
        deps(),
        { key: "agents.coach.enabled", value, reason: "issue 2256" },
        { agent: "den-builder" },
      );
      if (!c.ok) throw new Error(c.error);
      return c.personOnly === true;
    };
    expect([ask(true), ask(false), ask(null)]).toEqual([false, true, true]);
    for (const mode of ["personal", "strict"] as const)
      expect([
        mode,
        settingKind("agents.coach.enabled", mode, true).widens,
        settingKind("agents.coach.enabled", mode, false).widens,
      ]).toEqual([mode, false, true]);
  });
});
