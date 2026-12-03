import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";

const UI = path.join(__dirname, "../../../src/settings/ui");

describe("the Settings and Account pop-ups use Den's dialog words", () => {
  for (const file of ["settings-popup.js", "account-popup.js"])
    it(`${file} sets Den's words before it mounts the shell`, () => {
      const src = fs.readFileSync(path.join(UI, file), "utf-8");
      expect(src).toMatch(/import \{ useDenDialog \} from "\/page-kit\/ui\/dialog-den\.js";/);
      const set = src.indexOf("useDenDialog();");
      const mount = src.indexOf("mountSettingsShell({");
      expect(set).toBeGreaterThan(-1);
      expect(mount).toBeGreaterThan(set);
    });
});
