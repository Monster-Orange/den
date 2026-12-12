import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  registerInstall,
  registryDir,
} from "../../../src/shared/install-registry.js";

let tmp: string;
beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "reg-2567-")));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const state = (name: string): string => {
  const d = path.join(tmp, name);
  fs.mkdirSync(d, { mode: 0o700 });
  fs.chmodSync(d, 0o700);
  fs.writeFileSync(path.join(d, "web.secret"), "x", { mode: 0o600 });
  return d;
};

describe("issue 2567: throwaway installs never register in the person's registry", () => {
  it("a state folder in the temp area is not registered at the default registry", () => {
    const env = { HOME: path.join(tmp, "home") };
    const reg = registryDir(env);
    registerInstall(reg, { stateDir: state("a"), edgeKeyDirs: [] }, env);
    expect(fs.existsSync(reg)).toBe(false);
  });

  it("the same folder registers when the registry is named explicitly", () => {
    const reg = path.join(tmp, "installs");
    const env = { HOME: tmp, DEN_INSTALLS_DIR: reg };
    registerInstall(reg, { stateDir: state("a"), edgeKeyDirs: [] }, env);
    expect(fs.readdirSync(reg)).toHaveLength(1);
  });

  it("dist-smoke gives itself its own registry before it starts anything", () => {
    const sh = fs.readFileSync(
      path.join(__dirname, "../../../scripts/dist-smoke.sh"),
      "utf-8",
    );
    const at = sh.indexOf('export DEN_INSTALLS_DIR="$WORK/');
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(sh.indexOf("npm install"));
  });
});
