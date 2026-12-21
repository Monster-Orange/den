import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  checkSettingChange,
  runSettingChange,
  settingKind,
  type SettingChangeDeps,
} from "../../../src/ui/cli/setting-change.js";
import type { DenConfig } from "../../../src/shared/den-config.js";

let dir = "";
let running: string[] = [];

const deps = (): SettingChangeDeps => ({
  userFile: path.join(dir, "config", "local", "user.yml"),
  backupDir: path.join(dir, "state", "settings-backups"),
  denConfig: () => ({}) as DenConfig,
  audit: () => {},
  now: () => "2026-12-15T08:00:00.000Z",
  runningAgents: () => running,
});

const ask = (key: string, value: unknown) => ({
  key,
  value,
  reason: "issue 2853",
});
const keysOf = (key: string, value: unknown) => {
  const c = checkSettingChange(deps(), ask(key, value));
  if (!c.ok) throw new Error(c.error);
  return c.detailKeys;
};

beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-2853-")));
  fs.mkdirSync(path.dirname(deps().userFile), { recursive: true });
  fs.writeFileSync(deps().userFile, "editor: code\n");
  running = [];
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("issue 2853: agents.git.name and agents.git.email apply when an agent next starts", () => {
  it("the ask names the running agents that need a restart", () => {
    running = ["planner", "coder"];
    const keys = keysOf("agents.git.email", "machine@example.invalid");
    expect(keys).toContainEqual({
      key: "ap.det.setting_change.atAgentStart",
      vars: { agents: "planner, coder" },
    });
    expect(keys.map((k) => k.key)).not.toContain(
      "ap.det.setting_change.atOnce",
    );
  });

  it("with no agent running, the ask still says when it applies", () => {
    const keys = keysOf("agents.git.name", "machine");
    expect(keys.map((k) => k.key)).toContain(
      "ap.det.setting_change.atAgentStartNone",
    );
    expect(keys.map((k) => k.key)).not.toContain(
      "ap.det.setting_change.atOnce",
    );
  });

  it("the result says it applies at an agent's next start, and which agents", () => {
    running = ["planner"];
    const r = runSettingChange(
      deps(),
      ask("agents.git.email", "m@example.invalid"),
    );
    if (!r.ok) throw new Error(r.error);
    expect(r.applies).toBe("agent_start");
    expect(r.restartAgents).toEqual(["planner"]);
  });

  it("a setting that does apply at once still says so", () => {
    expect(
      settingKind("agents.coach.enabled", "personal", true).atAgentStart,
    ).toBeUndefined();
    const r = runSettingChange(deps(), ask("agents.coach.enabled", true));
    if (!r.ok) throw new Error(r.error);
    expect(r.applies).toBe("at_once");
    expect(r.restartAgents).toEqual([]);
    expect(keysOf("agents.coach.enabled", false).map((k) => k.key)).toContain(
      "ap.det.setting_change.atOnce",
    );
  });
});
