import { describe, expect, it } from "@jest/globals";
import { settingsShellHtml } from "../../../packages/den-ui/src/settings-shell.js";
import { settingFieldHtml } from "../../../packages/den-ui/src/setting-field.js";
import { kitT } from "../../../packages/den-ui/src/strings.js";

type Spec = Parameters<typeof settingsShellHtml>[0];
type Data = Record<string, unknown>;

const NOW = "2026-11-18T10:42:00.000Z";
const AT = "2026-11-18T10:40:00.000Z";
const clock = { now: NOW, zone: "UTC" };
const who = ["Owners"];
const last = { by: "@sam", at: AT };

const shell = (rows: unknown[], lang = "en") =>
  settingsShellHtml({
    kind: "settings",
    title: "Settings",
    base: "/",
    closeHref: "/",
    lang,
    panes: [{ id: "p", title: "P", rows }],
  } as unknown as Spec);

const pane = (row: Data, lang = "en") => {
  const h = shell([row], lang);
  const at = h.indexOf(`data-entry="${String(row.id)}"`);
  const start = h.lastIndexOf("<", at);
  return h.slice(start, h.indexOf("</section>", start));
};

const lineOf = (h: string, id: string) => {
  const m = h.match(
    new RegExp(`<(p|span) class="den-setrow-meta" id="${id}">(.*?)</\\1>`),
  );
  return m ? m[2].replace(/<\/?time[^>]*>/g, "") : null;
};

const whoText = (lang = "en") =>
  kitT(lang, "kit.setrow.who", { who: "Owners" });
const lastText = (lang = "en") =>
  kitT(lang, "kit.setrow.last", {
    who: "@sam",
    time: new Intl.RelativeTimeFormat(lang, { numeric: "auto" }).format(
      -2,
      "minute",
    ),
  });
const never = (lang = "en") => kitT(lang, "kit.setrow.never");

const describedBy = (h: string, re: RegExp) =>
  (h.match(re)?.[0].match(/aria-describedby="([^"]*)"/)?.[1] ?? "").split(" ");
const saveButtons = (h: string) =>
  h.match(/<button type="submit"|data-den-setrow-save/g)?.length ?? 0;
const enabled = (h: string) =>
  (h.match(/<(input|select|textarea)\b[^>]*>/g) ?? []).filter(
    (t) => !/type="hidden"/.test(t) && !/ disabled[ >]/.test(t),
  );

const KINDS: {
  name: string;
  row: Data;
  control: RegExp;
  saves: number;
}[] = [
  {
    name: "setting row",
    row: { kind: "toggle", id: "dl", label: "Downloads" },
    control: /<input type="checkbox"[^>]*>/,
    saves: 1,
  },
  {
    name: "switch that saves on flip",
    row: { kind: "toggle", id: "dl", label: "Downloads", instant: true },
    control: /<input type="checkbox"[^>]*>/,
    saves: 0,
  },
  {
    name: "form",
    row: {
      kind: "form",
      id: "dl",
      action: "/s",
      rows: [
        { kind: "text", id: "a", label: "A", value: "1", who, last },
        { kind: "toggle", id: "b", label: "B", who, last },
      ],
    },
    control: /<form [^>]*>/,
    saves: 1,
  },
];

describe.each(KINDS)("who and when on a $name", ({ row, control, saves }) => {
  const draw = (data: Data, lang = "en") =>
    pane({ ...row, ...clock, ...data }, lang);

  it.each([
    ["can change, changed", { who, last }, () => lastText()],
    ["can change, never", { who, last: null }, () => never()],
    [
      "can't change, changed",
      { who, last, readOnly: true },
      () => `${whoText()} · ${lastText()}`,
    ],
    [
      "can't change, never",
      { who, last: null, readOnly: true },
      () => `${whoText()} · ${never()}`,
    ],
    ["can't change, no history", { who, readOnly: true }, () => whoText()],
    [
      "nobody can",
      { who: [], last: null, readOnly: true },
      () => `${kitT("en", "kit.setrow.nobody")} · ${never()}`,
    ],
  ])("%s", (_n, data, expected) => {
    const h = draw(data);
    expect(lineOf(h, "dl-meta")).toBe(expected());
    expect(h.match(/den-setrow-meta/g)).toHaveLength(1);
    expect(describedBy(h, control)).toContain("dl-meta");
    const ro = "readOnly" in data;
    expect(saveButtons(h)).toBe(ro ? 0 : saves);
    expect(enabled(h).length === 0).toBe(ro);
  });

  it.each([
    ["can change, no data", {}],
    ["can change, who but no history", { who }],
    ["can't change, no data", { readOnly: true }],
  ])("%s: no line", (_n, data) => {
    const h = draw(data);
    expect(h).not.toContain("den-setrow-meta");
    expect(h).not.toContain("dl-meta");
  });

  it.each(["es", "ja"])("speaks %s", (lang) => {
    expect(lineOf(draw({ who, last, readOnly: true }, lang), "dl-meta")).toBe(
      `${whoText(lang)} · ${lastText(lang)}`,
    );
  });
});

describe("who and when: where the line sits", () => {
  it("a setting row and a switch: under the help, before Save", () => {
    const row = pane({ ...KINDS[0].row, help: "H", last, ...clock });
    expect(row.indexOf("dl-help")).toBeLessThan(row.indexOf('id="dl-meta"'));
    expect(row.indexOf('id="dl-meta"')).toBeLessThan(
      row.indexOf("data-den-setrow-save"),
    );
  });

  it("a form: in the Save's own bar, before Save, even with one field", () => {
    const h = pane({
      kind: "form",
      id: "m",
      action: "/s",
      rows: [{ kind: "text", id: "a", label: "A", value: "1" }],
      last,
      ...clock,
    });
    const bar = h.slice(h.indexOf('class="dn-k-act'));
    expect(bar.indexOf('id="m-meta"')).toBeGreaterThan(0);
    expect(bar.indexOf('id="m-meta"')).toBeLessThan(bar.indexOf("<button"));
    expect(h).not.toContain("dn-k-inrow");
  });

  it("a form someone can't change: no Save and no aside, Cancel stays", () => {
    const h = pane({
      kind: "form",
      id: "m",
      action: "/s",
      readOnly: true,
      who,
      cancel: {},
      aside: { label: "Delete" },
      rows: [{ kind: "text", id: "a", label: "A", value: "1" }],
    });
    expect(h).not.toContain('type="submit"');
    expect(h).not.toContain("dn-k-aside");
    expect(h).toContain('data-dn-action="cancel"');
  });

  const options = [{ value: "a", label: "A" }];
  const groups = [{ label: "G", items: options }];

  it.each([
    ["picker", { options, value: "a" }],
    ["pickers", { items: [{ id: "i", label: "I", value: "a", options }] }],
    ["toggles", { value: [], groups }],
    ["multipicker", { value: ["a"], groups }],
    ["searchpicker", { value: "a", groups }],
    ["swatch", { value: "red", options: [{ value: "red", label: "Red" }] }],
    ["order", { items: [...options, { value: "b", label: "B" }] }],
    ["text", { value: "1", type: "number", form: { action: "/s" } }],
    ["text", { value: "1" }],
  ])("a %s row carries it too, and greys out", (kind, extra) => {
    const h = pane({
      kind,
      id: "k",
      label: "K",
      ...extra,
      who,
      last,
      readOnly: true,
      ...clock,
    });
    expect(lineOf(h, "k-meta")).toBe(`${whoText()} · ${lastText()}`);
    expect(h).toMatch(/aria-describedby="[^"]*\bk-meta\b/);
    expect(saveButtons(h)).toBe(0);
    expect(enabled(h)).toEqual([]);
    expect(
      (h.match(/<button\b[^>]*>/g) ?? []).filter(
        (b) => !/ disabled[ >]/.test(b),
      ),
    ).toEqual([]);
  });

  it.each([
    ["picker", { options, value: "a" }],
    ["picker", { options, value: "a", form: { action: "/s" } }],
    ["text", { value: "1", type: "number" }],
    ["toggles", { value: [], groups }],
  ])("a %s row's line is in the pane's language", (kind, extra) => {
    for (const lang of ["es", "ja"]) {
      const h = pane(
        { kind, id: "k", label: "K", ...extra, last: null },
        lang,
      );
      expect(lineOf(h, "k-meta")).toBe(never(lang));
    }
  });

  it("a text field with its own Save: left of it", () => {
    const h = settingFieldHtml({
      id: "t",
      label: "T",
      value: "1",
      last,
      ...clock,
    });
    expect(h.indexOf('id="t-meta"')).toBeGreaterThan(0);
    expect(h.indexOf('id="t-meta"')).toBeLessThan(
      h.indexOf("data-den-setfield-save"),
    );
    expect(describedBy(h, /<input [^>]*>/)).toContain("t-meta");
  });
});
