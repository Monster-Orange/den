import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  clearTripwire,
  configLocalChanges,
  configLocalSnapshot,
  tripwireCalls,
} from "../tripwire.js";

describe("the opener tripwire", () => {
  it("open, osascript, xdg-open and x-www-browser are shims here: logged, failing, a link's query never kept", () => {
    for (const cmd of ["open", "osascript", "xdg-open", "x-www-browser"]) {
      const r = spawnSync(cmd, ["http://den.test/auth?c=SECRETCODE"], {
        timeout: 90_000,
        killSignal: "SIGKILL",
        encoding: "utf-8",
      });
      expect(r.status).toBe(1);
    }
    const calls = tripwireCalls();
    expect(calls).toEqual([
      "open http://den.test/auth",
      "osascript http://den.test/auth",
      "xdg-open http://den.test/auth",
      "x-www-browser http://den.test/auth",
    ]);
    expect(calls.join("\n")).not.toContain("SECRETCODE");
    clearTripwire();
    expect(tripwireCalls()).toEqual([]);
  });
});

describe("opctl and op (den#143)", () => {
  it("never this machine's own: opctl's read-only container list is an empty stand-in; any other opctl, and any op, fails the file", () => {
    const ls = spawnSync("opctl", ["container", "ls"], {
      timeout: 90_000,
      killSignal: "SIGKILL",
      encoding: "utf-8",
    });
    expect([ls.status, ls.stdout]).toEqual([0, ""]);
    expect(tripwireCalls()).toEqual([]);
    for (const [cmd, args] of [
      ["opctl", ["up", "web"]],
      ["op", ["read", "op://vault/item/field"]],
    ] as const) {
      const r = spawnSync(cmd, [...args], {
        timeout: 90_000,
        killSignal: "SIGKILL",
        encoding: "utf-8",
      });
      expect(r.status).toBe(1);
    }
    expect(tripwireCalls()).toEqual(["opctl up", "op read"]);
    clearTripwire();
  });
});

describe("the config/local check", () => {
  it("names a file added, changed or removed under a config/local", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "den-cfglocal-"));
    try {
      const dir = path.join(root, "config", "local");
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "keep.yml"), "a: 1\n");
      fs.writeFileSync(path.join(dir, "gone.yml"), "b: 1\n");
      const before = configLocalSnapshot(root);
      expect(configLocalChanges(root, before)).toEqual([]);
      fs.writeFileSync(path.join(dir, "keep.yml"), "a: 2\n");
      fs.rmSync(path.join(dir, "gone.yml"));
      fs.writeFileSync(path.join(dir, "user.yml"), "x: 1\n");
      expect(configLocalChanges(root, before)).toEqual([
        "changed config/local/keep.yml",
        "removed config/local/gone.yml",
        "added config/local/user.yml",
      ]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
