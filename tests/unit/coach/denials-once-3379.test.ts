import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as vm from "vm";
import { denialsTitleKey } from "../../../src/coach/ui/coach-improve.js";

const g = globalThis as unknown as { window?: unknown };
const had = g.window;
beforeAll(() => {
  g.window = { denShell: { t: (k: string) => k } };
});
afterAll(() => {
  g.window = had;
});

describe("a finding refused once a day (#3379)", () => {
  it("takes the singular title", () => {
    expect(denialsTitleKey(1)).toBe("co.pg.title.denialsOnce");
    expect(denialsTitleKey(2)).toBe("co.pg.title.denials");
  });

  it("has the singular title in every language", () => {
    for (const lang of ["en", "es", "ja"]) {
      const window: { denMessages?: Record<string, Record<string, string>> } =
        {};
      vm.runInNewContext(
        fs.readFileSync(`src/ui/server/public/i18n/${lang}.js`, "utf8"),
        { window },
      );
      expect(window.denMessages?.[lang]).toHaveProperty([
        "co.pg.title.denialsOnce",
      ]);
    }
  });
});
