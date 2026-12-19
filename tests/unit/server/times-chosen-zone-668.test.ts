import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { formatTime } from "../../../packages/den-ui/src/time.js";
import { browserRoots } from "../helpers/browser-files.js";

const PUBLIC = path.resolve(__dirname, "../../../src/ui/server/public");

const ALLOW: Record<string, string> = {
  "../../../page-frame/ui/shell.js":
    "fallback before /kit/time.js loads, with data-den-tz",
  "logs.html": "fixed-width log clock in the kit's zone",
  "islands/settings.js":
    "the kit's own time module, bundled with the Settings island",
};

const FORMATS = /\.toLocale(?:Date|Time)?String\s*\(|Intl\.DateTimeFormat\s*\(/;

function files(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...files(p));
    else if (/\.(js|mjs|html)$/.test(e.name)) out.push(p);
  }
  return out;
}

describe("T1 guard: public/ never formats a date itself", () => {
  it("only the allow-list calls toLocale*String or Intl.DateTimeFormat", () => {
    const hits: string[] = [];
    for (const f of browserRoots(PUBLIC).flatMap(files)) {
      const rel = path.relative(PUBLIC, f);
      if (ALLOW[rel]) continue;
      fs.readFileSync(f, "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (FORMATS.test(line)) hits.push(`${rel}:${i + 1}`);
        });
    }
    expect(hits).toEqual([]);
  });

  it("the guard catches a local format (it can fail)", () => {
    expect(FORMATS.test("new Date(x).toLocaleTimeString([], {})")).toBe(true);
    expect(FORMATS.test("d.toLocaleString(lang)")).toBe(true);
    expect(FORMATS.test("new Intl.DateTimeFormat('en')")).toBe(true);
    expect(FORMATS.test("formatTime(iso, { style: 'time' })")).toBe(false);
  });

  it("every allow-listed file still exists", () => {
    for (const f of Object.keys(ALLOW))
      expect(fs.existsSync(path.join(PUBLIC, f))).toBe(true);
  });
});

const g = globalThis as Record<string, unknown>;
const saved = { document: g.document, window: g.window };
function page(lang: string, zone: string) {
  const dataset: Record<string, string> = { denTz: zone };
  g.document = {
    documentElement: {
      lang,
      dataset,
      getAttribute: (n: string) =>
        n === "lang" ? lang : n === "data-den-tz" ? zone : null,
    },
  };
}

const ISO = "2026-11-16T00:32:05Z";
const ZONES = ["America/Los_Angeles", "Asia/Tokyo", "UTC"];
const LANGS = ["en", "es", "ja"];

describe("T2 parity: Den's way = the kit's way, same zone and language", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- untyped page modules
  let mods: Record<string, any>;
  beforeAll(async () => {
    g.window = {
      denShell: {
        t: (_k: string, v: Record<string, unknown> | undefined) =>
          v ? String(v.since ?? v.t ?? v.date ?? v.at ?? "") : _k,
      },
    };
    mods = {
      address: await import("../../../src/ui/server/public/address-card.js"),
      gate: await import("../../../src/gate/ui/gate-chip.js"),
      bell: await import("../../../src/ui/server/public/bell.js"),
      verify: await import("../../../src/gate/ui/verify-page.js"),
      settings: await import("../../../src/settings/ui/settings-registry.js"),
    };
  });
  afterAll(() => {
    g.document = saved.document;
    g.window = saved.window;
  });

  for (const zone of ZONES)
    for (const lang of LANGS)
      it(`${zone} · ${lang}`, () => {
        page(lang, zone);
        const time = formatTime(ISO, { style: "time" });
        const datetime = formatTime(ISO);
        const date = formatTime(ISO, { style: "date" });
        expect(time).toBe(
          formatTime(ISO, { style: "time", zone, locale: lang }),
        );

        expect(mods.address.clock(ISO)).toBe(time);
        expect(mods.gate.gateTime(ISO)).toBe(time);
        expect(
          mods.bell.noteText({
            msg: { key: "bell.m.x", vars: { since: ISO } },
          }),
        ).toBe(datetime);
        expect(mods.verify.metaLine({ endedAt: ISO })).toBe(datetime);
        expect(
          mods.settings.accountLine(
            { configured: true, set_at: ISO },
            (_k: string, v: Record<string, string>) => v?.date ?? _k,
          ).text,
        ).toBe(date);
        expect(mods.settings.appKeyWhen(ISO)).toBe(datetime);
      });
});
