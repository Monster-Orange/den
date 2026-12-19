import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { parse as parseYaml } from "yaml";
import {
  configKeyNames,
  patchConfigKey,
} from "../../../src/ui/cli/config-command.js";

describe("config: the hub queue days key", () => {
  it("is a known key", () => {
    expect(configKeyNames()).toContain("hub.delivery_max_queue_days");
  });

  it("sets, refuses out of range, and removes", () => {
    const user: Record<string, unknown> = {};
    expect(patchConfigKey(user, "hub.delivery_max_queue_days", 3)).toEqual({
      ok: true,
    });
    expect(user.hub).toEqual({ delivery_max_queue_days: 3 });
    const bad = patchConfigKey(user, "hub.delivery_max_queue_days", 0);
    expect(bad.ok).toBe(false);
    expect(user.hub).toEqual({ delivery_max_queue_days: 3 });
    expect(patchConfigKey(user, "hub.delivery_max_queue_days", null)).toEqual({
      ok: true,
    });
    expect(user.hub).toBeUndefined();
  });

  it("the command line: a good value is set, a bad one fails and changes nothing, rm removes", () => {
    const root = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), "den-config-hubdays-")),
    );
    try {
      fs.mkdirSync(path.join(root, "config", "local"), { recursive: true });
      fs.writeFileSync(path.join(root, "den.yml"), "product:\n  name: den\n");
      fs.writeFileSync(
        path.join(root, "config", "den.yml"),
        "environments: [local]\n",
      );
      const cli = (arg: string) =>
        spawnSync(
          path.join(process.cwd(), "node_modules", ".bin", "tsx"),
          [
            path.join(process.cwd(), "src", "ui", "cli", "index.ts"),
            "config",
            ...arg.split(" "),
          ],
          {
            timeout: 90_000,
            killSignal: "SIGKILL",
            cwd: root,
            encoding: "utf-8",
            env: {
              ...process.env,
              DEN_ROOT: root,
              DEN_HOME: path.join(root, "home"),
              HOME: path.join(root, "home"),
              TSX_DISABLE_CACHE: "1",
              NO_COLOR: "1",
            },
          },
        );
      const hub = () =>
        (
          (parseYaml(
            fs.readFileSync(
              path.join(root, "config", "local", "user.yml"),
              "utf-8",
            ),
          ) ?? {}) as Record<string, unknown>
        ).hub;
      expect(cli("hub.delivery_max_queue_days=3").status).toBe(0);
      expect(hub()).toEqual({ delivery_max_queue_days: 3 });
      for (const v of ["0", "9999", "abc", "2.5"]) {
        const bad = cli(`hub.delivery_max_queue_days=${v}`);
        expect(bad.status).not.toBe(0);
        expect(bad.stderr + bad.stdout).toContain(
          "hub.delivery_max_queue_days",
        );
        expect(hub()).toEqual({ delivery_max_queue_days: 3 });
      }
      expect(cli("rm hub.delivery_max_queue_days").status).toBe(0);
      expect(hub()).toBeUndefined();
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }, 120_000);
});
