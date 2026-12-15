import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import * as vm from "vm";

type Table = Record<string, string>;
const PUBLIC = path.join(process.cwd(), "src", "ui", "server", "public");
const read = (f: string) => fs.readFileSync(path.join(PUBLIC, f), "utf-8");

function catalogs(): Record<string, Table> {
  const window: Record<string, unknown> = {};
  const document = {
    getElementById: () => null,
    documentElement: { lang: "en" },
    addEventListener: () => {},
  };
  const ctx = vm.createContext({ window, document, Intl });
  for (const f of [
    "i18n/en.js",
    "i18n/es.js",
    "i18n/ja.js",
    "../../../page-frame/ui/shell.js",
  ]) {
    try {
      vm.runInContext(read(f), ctx, { filename: f });
    } catch {
      /* empty */
    }
  }
  return window.denMessages as Record<string, Table>;
}

const KEYS: Record<string, RegExp> = {
  "err.signin.pairLinkLead": /Settings › Access/,
  "err.signin.pairLinkWaiting": /approve/i,
  "err.signin.pairLinkDenied": /sign in|approve/i,
  "err.signin.pairLinkEnded": /new code|again/i,
  "err.signin.firstRunHere": /\{host\}/,
  "err.signin.claimSetUp": /Settings › Access/,
  "set.access.approveNeedsBrowser": /signed-in browser/,
  "set.access.approveNotAgent": /person/i,
};

const M = catalogs();

describe("issue 819: the new device's waits and refusals, in every language", () => {
  it.each(Object.keys(KEYS))("%s is in en, es and ja", (key) => {
    expect({
      en: typeof M.en?.[key],
      es: typeof M.es?.[key],
      ja: typeof M.ja?.[key],
    }).toEqual({ en: "string", es: "string", ja: "string" });
  });

  it.each(Object.entries(KEYS))(
    "%s says in English what to do next",
    (key, want) => {
      expect(M.en?.[key] ?? "").toMatch(want);
    },
  );

  it.each(Object.keys(KEYS))("%s is translated, not English", (key) => {
    expect([M.es?.[key] === M.en?.[key], M.ja?.[key] === M.en?.[key]]).toEqual([
      false,
      false,
    ]);
  });
});
