import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as yaml from "yaml";

type Change = typeof import("../../../src/ui/cli/setting-change.js");
type ConfigCmd = typeof import("../../../src/ui/cli/config-command.js");
type Mode = typeof import("../../../src/edge/server-mode.js");

let root = "";
const savedRoot = process.env.DEN_ROOT;
let change: Change;
let cli: ConfigCmd;
let mode: Mode;

const userYml = () => path.join(root, "config", "local", "user.yml");
const readUser = () =>
  (yaml.parse(fs.readFileSync(userYml(), "utf8")) ?? {}) as {
    edge?: Record<string, unknown>;
  };
const deps = () => ({
  userFile: userYml(),
  backupDir: path.join(root, "state", "settings-backups"),
  denConfig: () => ({}) as never,
  audit: () => {},
  now: () => "2026-12-29T20:00:00.000Z",
});
const ask = (value: unknown) => ({
  key: "edge.server",
  value,
  reason: "undo the takeover",
});

beforeAll(async () => {
  root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "den-2744-set-")),
  );
  fs.mkdirSync(path.join(root, "config", "local"), { recursive: true });
  fs.writeFileSync(path.join(root, "den.yml"), "product:\n  name: den\n");
  fs.writeFileSync(
    path.join(root, "config", "den.yml"),
    "environments: [local]\n",
  );
  process.env.DEN_ROOT = root;
  change = await import("../../../src/ui/cli/setting-change.js");
  cli = await import("../../../src/ui/cli/config-command.js");
  mode = await import("../../../src/edge/server-mode.js");
});
afterAll(() => {
  if (savedRoot === undefined) delete process.env.DEN_ROOT;
  else process.env.DEN_ROOT = savedRoot;
  fs.rmSync(root, { recursive: true, force: true });
});
beforeEach(() =>
  fs.writeFileSync(userYml(), "edge:\n  aliases: [a.localhost]\n"),
);

describe("issue 2744: edge.server is a setting", () => {
  it.each(["personal", "strict"] as const)(
    "on a %s install every change waits for the person's Allow",
    (install) => {
      for (const value of ["off", "auto", false, null]) {
        expect(change.settingKind("edge.server", install).widens).toBe(true);
        expect(change.settingKind("edge.server", install, value).widens).toBe(
          true,
        );
      }
      expect(change.settingKind("edge.server", install).category).toBe(
        "network",
      );
    },
  );

  it.each([
    ["off", "off"],
    [false, "off"],
    ["false", "off"],
    ["auto", "auto"],
  ])(
    "setting_change of %j writes %s and keeps the rest of the edge block",
    (value, written) => {
      const r = change.runSettingChange(deps(), ask(value));
      expect(r.ok).toBe(true);
      expect(readUser().edge).toEqual({
        aliases: ["a.localhost"],
        server: written,
      });
      expect(mode.edgeServerMode(root)).toBe(written);
    },
  );

  it("null puts Den's default back", () => {
    fs.writeFileSync(userYml(), "edge:\n  server: off\n");
    expect(change.runSettingChange(deps(), ask(null)).ok).toBe(true);
    expect(readUser().edge).toBeUndefined();
    expect(mode.edgeServerMode(root)).toBe("auto");
  });

  it.each([true, "on", "yes", "", 0, ["off"]])(
    "refuses %j and writes nothing",
    (value) => {
      const before = fs.readFileSync(userYml(), "utf8");
      const r = change.checkSettingChange(deps(), ask(value));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toContain("edge.server");
      expect(fs.readFileSync(userYml(), "utf8")).toBe(before);
    },
  );

  it("the config command sets, shows and removes it", async () => {
    const out: string[] = [];
    const log = jest
      .spyOn(console, "log")
      .mockImplementation((s) => void out.push(String(s)));
    try {
      await cli.cmdConfig(["edge.server=off"]);
      expect(mode.edgeServerMode(root)).toBe("off");
      out.length = 0;
      await cli.cmdConfig(["edge.server"]);
      expect(out).toEqual(["off"]);
      await cli.cmdConfig(["rm", "edge.server"]);
      expect(readUser().edge).toEqual({ aliases: ["a.localhost"] });
      await expect(cli.cmdConfig(["edge.server=on"])).rejects.toThrow(
        "edge.server",
      );
    } finally {
      log.mockRestore();
    }
  });
});
