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
  now: () => "2026-12-30T08:00:00.000Z",
});

const KEY = "agents.coach.triage";
const USER = "editor: code\nagents:\n  max_concurrent: 4\n";
const read = () =>
  yaml.parse(fs.readFileSync(deps().userFile, "utf-8")) as Record<
    string,
    unknown
  >;
const change = (value: unknown) =>
  runSettingChange(deps(), { key: KEY, value, reason: "issue 801" });

beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-801-")));
  fs.mkdirSync(path.dirname(deps().userFile), { recursive: true });
  fs.writeFileSync(deps().userFile, USER);
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("issue 801: setting_change takes agents.coach.triage", () => {
  it("true, false and null are written, and only that key changes", () => {
    expect(change(true).ok).toBe(true);
    expect(read().agents).toEqual({
      max_concurrent: 4,
      coach: { triage: true },
    });
    expect(change(false).ok).toBe(true);
    expect(read().agents).toEqual({
      max_concurrent: 4,
      coach: { triage: false },
    });
    expect(change(null).ok).toBe(true);
    expect(read().agents).toEqual({ max_concurrent: 4 });
  });

  it("any other value is refused, and nothing is written", () => {
    for (const v of ["yes", 1, { on: true }])
      expect([v, change(v).ok]).toEqual([v, false]);
    expect(read()).toEqual(yaml.parse(USER));
  });

  it("turning it on waits for the person's own Allow; turning it off doesn't", () => {
    const ask = (value: unknown) => {
      fs.writeFileSync(
        deps().userFile,
        `${USER}  coach:\n    triage: ${value === true ? "false" : "true"}\n`,
      );
      const c = checkSettingChange(
        deps(),
        { key: KEY, value, reason: "issue 801" },
        { agent: "den-builder" },
      );
      if (!c.ok) throw new Error(c.error);
      return c.personOnly === true;
    };
    expect([ask(true), ask(false), ask(null)]).toEqual([true, false, false]);
    for (const mode of ["personal", "strict"] as const)
      expect([
        mode,
        settingKind(KEY, mode, true).widens,
        settingKind(KEY, mode, false).widens,
      ]).toEqual([mode, true, false]);
  });
});
