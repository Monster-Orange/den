import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import * as vm from "vm";

const PUBLIC = path.join(process.cwd(), "src/ui/server/public");

function load(...files: string[]): Record<string, Record<string, string>> {
  const window: { denMessages?: Record<string, Record<string, string>> } = {};
  const ctx = vm.createContext({
    window,
    document: {
      getElementById: () => null,
      documentElement: { lang: "en" },
      addEventListener: () => {},
    },
    Intl,
  });
  for (const f of files) {
    const src = fs.readFileSync(path.join(PUBLIC, f), "utf-8");
    try {
      vm.runInContext(src, ctx);
    } catch {
      /* the shell needs a real page after its catalog */
    }
  }
  return window.denMessages ?? {};
}

describe("the English catalog lives in i18n/en.js (issue 2136)", () => {
  it("the shell adds no English string of its own", () => {
    expect(
      Object.keys(load("../../../page-frame/ui/shell.js").en ?? {}),
    ).toEqual([]);
  });

  it.each(["es", "ja"])(
    "en.js alone has every key that %s translates",
    (lang) => {
      const en = load("i18n/en.js").en;
      const theirs = Object.keys(load(`i18n/${lang}.js`)[lang]).filter(
        (k) => !/\.(zero|one|two|few|many|other)$/.test(k),
      );
      expect(theirs.length).toBeGreaterThan(1000);
      expect(theirs.filter((k) => !(k in en))).toEqual([]);
    },
  );
});
