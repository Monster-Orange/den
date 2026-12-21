import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as yaml from "yaml";
import {
  checkSettingChange,
  runSettingChange,
  type SettingChangeDeps,
} from "../../../src/ui/cli/setting-change.js";
import type { DenConfig } from "../../../src/shared/den-config.js";

let dir = "";
const file = () => path.join(dir, "config", "local", "user.yml");
const deps = (): SettingChangeDeps => ({
  userFile: file(),
  backupDir: path.join(dir, "state", "settings-backups"),
  denConfig: () => ({}) as DenConfig,
  audit: () => {},
  now: () => "2026-12-16T20:00:00.000Z",
});

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sc-bool-"));
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), "editor: code\n");
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("setting_change takes a boolean however the client sends it (issue 3023)", () => {
  it.each([true, "true"])("outbox.socket_route = %p turns it on", (value) => {
    const r = runSettingChange(deps(), {
      key: "outbox.socket_route",
      value,
      reason: "turn on the socket route",
    });
    if (!r.ok) throw new Error(r.error);
    const user = yaml.parse(fs.readFileSync(file(), "utf-8"));
    expect(user.outbox.socket_route).toBe(true);
  });

  it.each([false, "false"])(
    "outbox.socket_route = %p turns it off",
    (value) => {
      fs.writeFileSync(file(), "outbox:\n  socket_route: true\n");
      const r = runSettingChange(deps(), {
        key: "outbox.socket_route",
        value,
        reason: "turn off",
      });
      if (!r.ok) throw new Error(r.error);
      const user = yaml.parse(fs.readFileSync(file(), "utf-8"));
      expect(user.outbox?.socket_route).not.toBe(true);
    },
  );

  it('another boolean key (web.agent_view) takes "true" too', () => {
    fs.writeFileSync(file(), "web:\n  agent_view: false\n");
    const r = runSettingChange(deps(), {
      key: "web.agent_view",
      value: "true",
      reason: "show it",
    });
    if (!r.ok) throw new Error(r.error);
    expect(yaml.parse(fs.readFileSync(file(), "utf-8")).web.agent_view).toBe(
      true,
    );
  });

  it.each([false, "false"])(
    "in strict mode, switching agents.subagents_respect_load_hold off as %p waits for the person",
    (value) => {
      fs.writeFileSync(
        file(),
        "install_mode: strict\nagents:\n  subagents_respect_load_hold: true\n",
      );
      const c = checkSettingChange(deps(), {
        key: "agents.subagents_respect_load_hold",
        value,
        reason: "let sub-agents start",
      });
      if (!c.ok) throw new Error(c.error);
      expect(c.personOnly).toBe(true);
    },
  );
});
