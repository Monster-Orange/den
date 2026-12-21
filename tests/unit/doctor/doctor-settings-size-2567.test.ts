import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { sharedUserLines } from "../../../src/doctor/doctor-command.js";
import { SETTINGS_WARN_BYTES } from "../../../src/shared/agents/settings-size.js";
import { registerInstall } from "../../../src/shared/install-registry.js";

let root = "";
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-2567d-")));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function install(name: string): string {
  const d = path.join(root, name);
  fs.mkdirSync(d, { mode: 0o700 });
  fs.chmodSync(d, 0o700);
  fs.writeFileSync(path.join(d, "web.secret"), "x", { mode: 0o600 });
  return d;
}

function settings(state: string, id: string, bytes: number): void {
  const dir = path.join(state, "agent-files", id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "settings.json"), "x".repeat(bytes));
}

const checks = (stateDir: string, serverRunning = false) =>
  sharedUserLines("Den", {
    stateDir,
    registry: path.join(root, "installs"),
    home: root,
    serverRunning: () => serverRunning,
    trailReadable: true,
    unsandboxed: () => [],
    reposOf: () => [],
  }).checks;

describe("issue 2567: Doctor before the settings limit", () => {
  it("an agent's settings file past the warning size is a warning with its bytes", () => {
    const own = install("own");
    settings(own, "big", SETTINGS_WARN_BYTES + 1);
    settings(own, "small", 100);
    const rows = checks(own).filter((c) =>
      c.id.startsWith("agent_settings_size:"),
    );
    expect(rows.map((r) => [r.id, r.status, r.count])).toEqual([
      ["agent_settings_size:big", "warn", SETTINGS_WARN_BYTES + 1],
    ]);
  });

  it("the same-login row carries the number of other installs", () => {
    const own = install("own");
    const reg = path.join(root, "installs");
    registerInstall(reg, { stateDir: own, edgeKeyDirs: [] });
    registerInstall(reg, { stateDir: install("other"), edgeKeyDirs: [] });
    expect(checks(own).find((c) => c.id === "shared_user")!.count).toBe(1);
  });

  it("a temp-area install that is running is not told to register", () => {
    const own = install("own");
    const saved = process.env.DEN_INSTALLS_DIR;
    delete process.env.DEN_INSTALLS_DIR;
    try {
      expect(
        checks(own, true).find((c) => c.id === "install_registry")!.status,
      ).toBe("ok");
    } finally {
      process.env.DEN_INSTALLS_DIR = saved;
    }
  });
});
