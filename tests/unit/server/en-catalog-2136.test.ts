import { describe, expect, it } from "@jest/globals";
import { runCatalogs as load } from "./helpers/en-catalog.js";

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
