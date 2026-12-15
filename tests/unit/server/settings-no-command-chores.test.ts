import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import * as vm from "vm";
import { BUILTIN_CATALOG } from "../../../src/shared/agents/catalog.js";
import { readSettingsSources } from "./helpers/settings-sources.js";

type Table = Record<string, string>;
const PUBLIC = path.join(process.cwd(), "src", "ui", "server", "public");
const read = (f: string) => fs.readFileSync(path.join(PUBLIC, f), "utf-8");

function catalogs(...files: string[]): Record<string, Table> {
  const window: Record<string, unknown> = {};
  const document = {
    getElementById: () => null,
    documentElement: { lang: "en" },
    addEventListener: () => {},
  };
  const ctx = vm.createContext({ window, document, Intl });
  for (const f of files) {
    try {
      vm.runInContext(read(f), ctx, { filename: f });
    } catch {
      /* empty */
    }
  }
  return window.denMessages as Record<string, Table>;
}

const VENDOR_CMDS = BUILTIN_CATALOG.flatMap((e) =>
  e.signIn?.command ? [e.signIn.command] : [],
);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const cmdOf = (ticks: boolean) =>
  String.raw`(?:\{cmd\}|__DEN_CLI__|<code>${ticks ? "|`[^`\n]+`" : ""}${VENDOR_CMDS.map((c) => `|${esc(c)}`).join("")})`;
function rules(ticks: boolean): Record<string, RegExp[]> {
  const CMD = cmdOf(ticks);
  return {
    en: [
      new RegExp(
        String.raw`\b(?:run|type|paste|enter|make|create|use|then)\b[^.!?\n]{0,30}?${CMD}`,
        "i",
      ),
    ],
    es: [
      new RegExp(
        String.raw`(?:^|[^\p{L}])(?:ejecut[ae]r?|ejecute|escrib[ae]|escribir|peg[ae]|pegue|pegar|cr[eé]a(?:r|lo|la)?|cree|haz|haga|usa|usar|use|utiliza|luego)(?![\p{L}])[^.!?\n]{0,30}?${CMD}`,
        "iu",
      ),
      new RegExp(String.raw`\bdespu[eé]s\s+${CMD}`, "i"),
    ],
    ja: [
      new RegExp(
        String.raw`${CMD}[^。\n]{0,30}?(?:実行|入力|貼り付け|作|保存)`,
      ),
      new RegExp(
        String.raw`(?:実行|入力|貼り付け)[^。\n]{0,10}?${cmdOf(false)}`,
      ),
    ],
  };
}
const CHORE = rules(true);
const CODE_CHORE = rules(false);
const TAIL =
  /(?:^|[.!?]\s+|。)(?:__DEN_CLI__|\{cmd\})(?:(?![.!?]\s|。[\s\S])[\s\S])*$/;
const withoutTail = (s: string) => s.replace(TAIL, "");
const chore = (lang: string, s: string) =>
  CHORE[lang].some((r) => r.test(withoutTail(s)));

const REGISTRY = readSettingsSources();
const messages = catalogs(
  "i18n/en.js",
  "i18n/es.js",
  "i18n/ja.js",
  "../../../page-frame/ui/shell.js",
);
const LOOKED_UP = new Set(
  [...REGISTRY.matchAll(/\b(?:L|t)\(\s*"([\w.-]+)"/g)].map((m) => m[1]),
);
const keys = (lang: string) =>
  Object.keys(messages[lang] ?? {}).filter(
    (k) => k.startsWith("set.") || LOOKED_UP.has(k),
  );

const VENDOR_STEP = {
  key: "keep.setup",
  reason: "the vendor's own sign-in command; no Den action can run it yet",
  issue: 405,
};

describe("issue 393: Settings never gives a person a command to run", () => {
  it("the catalogs loaded, with Settings' keys in each", () => {
    for (const lang of ["en", "es", "ja"])
      expect([lang, keys(lang).length > 100]).toEqual([lang, true]);
    expect(LOOKED_UP.size).toBeGreaterThan(50);
  });

  it("the guard sees a chore, and lets a bare equivalent be", () => {
    expect(chore("en", "Not signed in: run {cmd}")).toBe(true);
    expect(chore("en", "Type <code>x</code> in a terminal")).toBe(true);
    expect(chore("es", "Sin sesión iniciada: ejecuta {cmd}")).toBe(true);
    expect(
      chore("ja", "サインインしていません: {cmd} を実行してください"),
    ).toBe(true);
    expect(chore("en", "Add one to the edge block, then {cmd}.")).toBe(true);
    expect(chore("es", "Añade uno y luego {cmd}.")).toBe(true);
    expect(chore("en", "How many lines. __DEN_CLI__ config x=1")).toBe(false);
    expect(chore("en", "Runs at start. __DEN_CLI__ config x=1")).toBe(false);
    expect(VENDOR_CMDS).toContain("claude setup-token");
    expect(
      chore(
        "en",
        "Make one with claude setup-token, then __DEN_CLI__ agents token set.",
      ),
    ).toBe(true);
    expect(chore("en", "Make one with <code>claude setup-token</code>.")).toBe(
      true,
    );
    expect(chore("en", "Use `den agents token set` for it.")).toBe(true);
    expect(chore("en", "Saved, then __DEN_CLI__ agents token set.")).toBe(true);
    expect(chore("en", "Then {cmd} saves it. Off: nothing.")).toBe(true);
    expect(
      chore("es", "Crea uno con claude setup-token y luego __DEN_CLI__ x."),
    ).toBe(true);
    expect(
      chore(
        "ja",
        "claude setup-token で作り、__DEN_CLI__ agents token set で保存",
      ),
    ).toBe(true);
    expect(
      chore(
        "en",
        "Off: agents stop. __DEN_CLI__ config agents.keep=true, then __DEN_CLI__ service install",
      ),
    ).toBe(false);
    expect(chore("ja", "止まります。__DEN_CLI__ web url と同じです。")).toBe(
      false,
    );
    expect(chore("en", "Flagged in `gate status` and on the page.")).toBe(
      false,
    );
    expect(chore("en", "Sign in with your Claude account.")).toBe(false);
    expect(
      chore("en", "Saved. __DEN_CLI__ x. Then {cmd} saves it. Off: nothing."),
    ).toBe(true);
  });

  it("settings-registry.js says no such thing", () => {
    const LITERAL = /"((?:[^"\\\n]|\\.)*)"/g;
    const bad = REGISTRY.split("\n")
      .map((line, i) => [i + 1, line] as const)
      .filter(
        ([, line]) =>
          [...line.matchAll(LITERAL)].some((m) => chore("en", m[1])) ||
          CODE_CHORE.en.some((r) => r.test(line.replace(LITERAL, '""'))),
      )
      .map(([n, line]) => `${n}: ${line.trim()}`);
    expect(bad).toEqual([]);
  });

  it.each(["en", "es", "ja"])(
    "%s Settings strings say no such thing",
    (lang) => {
      const table = messages[lang];
      const bad = keys(lang)
        .filter((k) => chore(lang, table[k]) || chore("en", table[k]))
        .map((k) => `${k}: ${table[k]}`);
      expect(bad).toEqual([]);
    },
  );

  it("names its single exception, which is still on the page", () => {
    expect(VENDOR_STEP.issue).toBe(405);
    expect(REGISTRY).toMatch(
      new RegExp(`t\\("${esc(VENDOR_STEP.key)}"\\)\\)\\} <code>`),
    );
    for (const lang of ["en", "es", "ja"])
      expect(messages[lang][VENDOR_STEP.key]).toBeTruthy();
  });
});
