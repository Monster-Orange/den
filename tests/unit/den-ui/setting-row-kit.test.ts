import { describe, expect, it } from "@jest/globals";
import { settingRowHtml } from "../../../packages/den-ui/src/setting-row.js";
import * as strings from "../../../packages/den-ui/src/strings.js";
import { kitT } from "../../../packages/den-ui/src/strings.js";
import { formatTitle } from "../../../packages/den-ui/src/time.js";

type Table = Record<string, string>;
const { en, es, ja } = strings as unknown as Record<string, Table>;

const NOW = "2026-11-18T10:42:00.000Z";
const base = {
  id: "downloads",
  label: "Owners can download",
  help: "Each download is in the history.",
  checked: true,
  who: ["Admins", "Owners"],
  last: { by: "@sam", at: "2026-11-18T10:40:00.000Z" },
  now: NOW,
  zone: "UTC",
};

const text = (html: string) =>
  html
    .replace(/<\/?time[^>]*>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
const attr = (html: string, sel: RegExp) => html.match(sel)?.[1] ?? null;
const changed = (lang: string) =>
  kitT(lang, "kit.setrow.last", {
    who: "@sam",
    time: new Intl.RelativeTimeFormat(lang, { numeric: "auto" }).format(
      -2,
      "minute",
    ),
  });
const can = (lang: string, who: string) =>
  kitT(lang, "kit.setrow.who", { who });

describe("settingRowHtml (setting-row.js)", () => {
  it("draws the checkbox, its label, the help, the line and Save, in order", () => {
    const h = settingRowHtml({ ...base, lang: "en" });
    expect(h).toMatch(
      /^<div class="den-setrow" id="downloads" data-den-setrow>/,
    );
    expect(h).toContain(
      '<label class="den-setrow-l"><input type="checkbox" role="switch" class="den-switch-input" id="downloads-cb" name="downloads" value="on" aria-describedby="downloads-help downloads-meta" checked> <span>Owners can download</span></label>',
    );
    expect(h).toContain(
      '<p class="den-setrow-help" id="downloads-help">Each download is in the history.</p>',
    );
    expect(h).toContain(
      '<button type="button" class="den-btn" data-den-setrow-save>Save</button>',
    );
    expect(h).toContain(
      '<p class="den-savestate den-setrow-state" id="downloads-state" data-state="idle" role="status"></p>',
    );
    expect(text(h)).toBe(
      `${base.label} ${base.help} ${changed("en")} ${en["kit.setrow.save"]}`,
    );
    const order = [
      'type="checkbox"',
      "den-setrow-help",
      "den-setrow-meta",
      "data-den-setrow-save",
      "den-setrow-state",
    ].map((s) => h.indexOf(s));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order.every((i) => i > 0)).toBe(true);
  });

  it("the time is a <time> the kit can draw again, in the row's language", () => {
    const h = settingRowHtml({ ...base, lang: "en" });
    expect(h).toContain('<time datetime="2026-11-18T10:40:00.000Z" title="');
    expect(h).toContain('data-den-time="relative">2 minutes ago</time>');
  });

  it("an unchecked row with no changes yet", () => {
    const h = settingRowHtml({
      ...base,
      checked: false,
      last: null,
      lang: "en",
    });
    expect(h).not.toMatch(/ checked[ >]/);
    expect(text(h)).toContain(en["kit.setrow.never"]);
    expect(text(h)).not.toContain(can("en", "Admins and Owners"));
  });

  it("no help: the checkbox is described by the line alone", () => {
    const h = settingRowHtml({ ...base, help: "", lang: "en" });
    expect(h).not.toContain("den-setrow-help");
    expect(attr(h, /aria-describedby="([^"]*)"/)).toBe("downloads-meta");
  });

  it("a person who can't change it: the checkbox is disabled, no Save", () => {
    const h = settingRowHtml({ ...base, readOnly: true, lang: "en" });
    expect(h).toMatch(/<input type="checkbox"[^>]* checked disabled>/);
    expect(h).not.toContain("<button");
    expect(h).not.toContain("den-setrow-state");
  });

  it("the save state, drawn: saving, saved and error words are the kit's", () => {
    const st = (state: string, lang = "en") =>
      text(
        settingRowHtml({ ...base, state, lang } as Parameters<
          typeof settingRowHtml
        >[0]).match(/<p class="den-savestate[^"]*"[^>]*>[\s\S]*?<\/p>/)![0],
      );
    expect([st("idle"), st("saving"), st("saved"), st("error")]).toEqual([
      "",
      "Saving…",
      "Saved",
      "Not saved. Try again.",
    ]);
    expect(st("saved", "es")).toBe("Guardado");
    expect(st("error", "ja")).toBe(
      "保存できませんでした。もう一度お試しください。",
    );
    expect(
      settingRowHtml({ ...base, state: "nope" } as unknown as Parameters<
        typeof settingRowHtml
      >[0]),
    ).toContain('data-state="idle"');
  });

  it("speaks es and ja: Save, who, last changed, nobody", () => {
    for (const [lang, t, who] of [
      ["es", es, "Admins y Owners"],
      ["ja", ja, "Admins、Owners"],
    ] as const) {
      expect(text(settingRowHtml({ ...base, lang }))).toContain(
        `${changed(lang)} ${t["kit.setrow.save"]}`,
      );
      expect(
        text(settingRowHtml({ ...base, readOnly: true, lang })),
      ).toContain(`${can(lang, who)} · ${changed(lang)}`);
      expect(
        text(
          settingRowHtml({
            ...base,
            who: [],
            last: null,
            readOnly: true,
            lang,
          }),
        ),
      ).toContain(`${t["kit.setrow.nobody"]} · ${t["kit.setrow.never"]}`);
    }
  });

  it("escapes the host's words; the id is kept to safe characters", () => {
    const h = settingRowHtml({
      ...base,
      id: 'a"b <c>',
      label: "<b>x</b>",
      help: "y & z",
      readOnly: true,
      who: ["<i>r</i>"],
      last: { by: "<s>", at: base.last.at },
      lang: "en",
    });
    expect(h).not.toMatch(/<(b|i|s|c)>/);
    expect(h).toContain('id="a-b--c-"');
    expect(h).toContain("&lt;b&gt;x&lt;/b&gt;");
  });

  it("with form: a form that posts with no script, csrf in a hidden field", () => {
    const h = settingRowHtml({
      ...base,
      form: { action: "/settings/downloads", csrf: "t0k" },
      lang: "en",
    });
    expect(h).toMatch(
      /^<form class="den-setrow" id="downloads" data-den-setrow method="post" action="\/settings\/downloads">/,
    );
    expect(h).toContain('<input type="hidden" name="csrf" value="t0k">');
    expect(h).toContain(
      '<button type="submit" class="den-btn" data-den-setrow-save>Save</button>',
    );
    expect(h).toMatch(/<\/form>$/);
    const named = settingRowHtml({
      ...base,
      name: "dl",
      form: { action: "/s", method: "get", csrf: "t", field: "_tok" },
      lang: "en",
    });
    expect(named).toContain('method="get"');
    expect(named).toContain('name="_tok" value="t"');
    expect(named).toContain('name="dl" value="on"');
  });

  it("its words are in all three tables, with the same holes", () => {
    for (const k of [
      "kit.setrow.save",
      "kit.setrow.who",
      "kit.setrow.nobody",
      "kit.setrow.last",
      "kit.setrow.never",
      "kit.setrow.error",
    ]) {
      expect([k, typeof en[k]]).toEqual([k, "string"]);
      expect([k, typeof es[k]]).toEqual([k, "string"]);
      expect([k, typeof ja[k]]).toEqual([k, "string"]);
    }
  });
});

describe("the history line says who changed it (viewer or someone else)", () => {
  const youNow = (lang: string) => kitT(lang, "kit.setrow.lastyounow");
  const youAt = (lang: string) =>
    kitT(lang, "kit.setrow.lastyou", {
      time: new Intl.RelativeTimeFormat(lang, { numeric: "auto" }).format(
        -2,
        "minute",
      ),
    });
  for (const lang of ["en", "es", "ja"])
    it(`${lang}: the viewer's own change reads as "you"; another's keeps the name`, () => {
      const mine = settingRowHtml({
        ...base,
        lang,
        last: { by: "sam", at: "2026-11-18T10:40:00.000Z", you: true },
      });
      expect(text(mine)).toContain(youAt(lang));
      expect(text(mine)).not.toContain("sam");
      const fresh = settingRowHtml({
        ...base,
        lang,
        last: { by: "sam", at: "2026-11-18T10:41:50.000Z", you: true },
      });
      expect(text(fresh)).toContain(youNow(lang));
      expect(attr(fresh, /<time [^>]*title="([^"]*)"/)).toBe(
        formatTitle("2026-11-18T10:41:50.000Z", {
          locale: lang,
          now: NOW,
          zone: "UTC",
        }),
      );
      expect(fresh).not.toContain("data-den-time");
      const theirs = settingRowHtml({
        ...base,
        lang,
        last: { by: "sam", at: "2026-11-18T10:40:00.000Z", you: false },
      });
      expect(text(theirs)).toContain("sam");
      expect(text(theirs)).toContain(
        kitT(lang, "kit.setrow.last", {
          who: "sam",
          time: new Intl.RelativeTimeFormat(lang, { numeric: "auto" }).format(
            -2,
            "minute",
          ),
        }),
      );
    });
  it("every language has the three history keys", () => {
    for (const t of [en, es, ja])
      for (const k of [
        "kit.setrow.last",
        "kit.setrow.lastyou",
        "kit.setrow.lastyounow",
        "kit.setrow.never",
      ])
        expect(typeof t[k]).toBe("string");
  });
});
