import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { contextsHtml, dialogNavHtml } from "../../../packages/den-ui/src/dialog-nav.js";

const SRC = path.join(__dirname, "../../../packages/den-ui/src");

const PANES = [
  { id: "profile", title: "Profile", group: "You", body: "<p>Ward</p>" },
  { id: "prefs", title: "Preferences", group: "You", terms: "Theme Mode", body: "" },
  { id: "devices", title: "Devices <&>", group: "Security", desc: "Browsers", body: "<p>x</p>" },
];
const spec = (o: Record<string, unknown> = {}) => ({
  id: "dn-account",
  title: "Account",
  param: "account",
  panes: PANES,
  base: "/",
  closeHref: "/",
  ...o,
});

describe("den-ui dialog-nav: the account pop-up's HTML", () => {
  it("is a kit panel dialog with Hub's dn hooks", () => {
    const h = dialogNavHtml({ ...spec(), as: "dialog" });
    expect(h).toMatch(/^<dialog\b[^>]*\bid="dn-account"/);
    expect(h).toMatch(/<dialog\b[^>]*class="[^"]*\bdn\b/);
    expect(h).toMatch(/<dialog\b[^>]*data-dn-param="account"/);
    expect(h).toMatch(/<dialog\b[^>]*data-dn-current="profile"/);
    expect(h).toContain('class="dk-body"');
    expect(h).toContain('data-dk="close"');
  });

  it("draws one row and one section per pane, the first one shown", () => {
    const h = dialogNavHtml(spec());
    const rows = [...h.matchAll(/<a class="dn-row" href="([^"]*)" data-pane="([^"]*)"([^>]*)>/g)];
    expect(rows.map((r) => r[2])).toEqual(["profile", "prefs", "devices"]);
    expect(rows[0][1]).toBe("/?account=profile");
    expect(rows[0][3]).toContain('aria-current="true"');
    expect(rows[1][3]).not.toContain("aria-current");
    const secs = [...h.matchAll(/<section class="dn-pane" id="([^"]*)" data-pane="([^"]*)"[^>]*?( hidden)?>/g)];
    expect(secs.map((s) => [s[2], Boolean(s[3])])).toEqual([
      ["profile", false],
      ["prefs", true],
      ["devices", true],
    ]);
    expect(h).toContain('data-terms="theme mode"');
  });

  it("opens at current, and falls back to the first for an unknown pane", () => {
    expect(dialogNavHtml(spec({ current: "devices" }))).toMatch(/data-dn-current="devices"/);
    expect(dialogNavHtml(spec({ current: "nope" }))).toMatch(/data-dn-current="profile"/);
  });

  it("captions each group once, escapes titles, and keeps body HTML", () => {
    const h = dialogNavHtml(spec());
    expect(h.match(/class="dn-cap"/g)).toHaveLength(2);
    expect(h).toContain("Devices &lt;&amp;&gt;");
    expect(h).toContain("<p>Ward</p>");
    expect(h).toContain('<p class="dn-desc">Browsers</p>');
  });

  it("marks empty and lazy bodies for load()", () => {
    const h = dialogNavHtml(spec({ panes: [...PANES, { id: "n", title: "N", lazy: "/x?a=1&b=2" }] }));
    expect(h).toMatch(/data-pane="prefs"[\s\S]*?<div class="dn-pane-body" data-dn-load>/);
    expect(h).toContain('data-dn-lazy="/x?a=1&amp;b=2"');
  });

  it("has a search box, back links, a no-match line and the foot", () => {
    const h = dialogNavHtml(spec({ foot: '<a href="/settings">Settings ↗</a>' }));
    expect(h).toContain('class="dn-q"');
    expect(h).toContain('id="dn-account-q"');
    expect(h.match(/data-dn-back/g)).toHaveLength(3);
    expect(h).toContain("data-dn-none hidden");
    expect(h).toContain('<div class="dn-foot"><a href="/settings">Settings ↗</a></div>');
  });

  it("as a pop-up, puts the foot's links at the start of the footer, not in the sidebar", () => {
    const h = dialogNavHtml(spec({ as: "dialog", foot: '<a href="/account">Account ↗</a>' }));
    const side = h.slice(h.indexOf('class="dn-side"'), h.indexOf('class="dn-panes"'));
    expect(side).not.toContain("Account ↗");
    const foot = h.slice(h.lastIndexOf('class="dk-ft"'));
    expect(foot).toMatch(/data-dk-start>.*Account ↗.*<\/span>/);
  });

  it("uses the kit's words in the page's language, and the caller's", () => {
    const es = dialogNavHtml(spec({ lang: "es", as: "dialog" }));
    expect(es).toContain('placeholder="Buscar"');
    expect(es).toContain('aria-label="Cerrar"');
    const ja = dialogNavHtml(spec({ lang: "ja", as: "dialog", words: { search: "探す" } }));
    expect(ja).toContain('placeholder="探す"');
    expect(ja).toContain('aria-label="閉じる"');
  });

  it("as a page, closes with the dialog's ✕ glyph link, named for assistive tech (issue 2424)", () => {
    const h = dialogNavHtml(spec({ as: "page", closeHref: "/home" }));
    const link = /<a class="den-btn dk-btn dk-x" href="\/home" data-dn-close([^>]*)>([\s\S]*?)<\/a>/.exec(h);
    expect(link?.[1]).toMatch(/\baria-label="[^"]+"/);
    expect(link?.[1]).toMatch(/\btitle="[^"]+"/);
    expect(link?.[2]).toBe('<span class="dk-x-i" aria-hidden="true">✕</span>');
  });

  it("as a page, is a region with a Close link", () => {
    const h = dialogNavHtml(spec({ as: "page", closeHref: "/home" }));
    expect(h).toMatch(/^<div class="dn dn-page" id="dn-account" role="region"/);
    expect(h).toContain('href="/home" data-dn-close');
  });

  it("is exported, typed and styled", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(SRC, "../package.json"), "utf8"));
    expect(pkg.exports["./dialog-nav"]).toBe("./src/dialog-nav.js");
    expect(pkg.exports["./dialog-nav.css"]).toBe("./src/dialog-nav.css");
    const dts = fs.readFileSync(path.join(SRC, "dialog-nav.d.ts"), "utf8");
    for (const n of ["dialogNavHtml", "mountDialogNav", "hydrateDialogNav"]) expect(dts).toContain(`function ${n}`);
    const css = fs.readFileSync(path.join(SRC, "dialog-nav.css"), "utf8");
    expect(css).toContain("dialog.dn");
    expect(css).toMatch(/@media \(max-width: 600px\)/);
  });
});

describe("den-ui dialog-nav: Settings for (contexts)", () => {
  const items = [
    { id: "den", label: "This Den", href: "/settings?settings=general", current: true },
    { id: "projects", label: "All projects", href: "/settings?settings=projects" },
    { id: "p-a&b", label: "A & B", href: "/settings?settings=general&project=a" },
  ];
  it("draws a linked list and a select, one per context, the current marked", () => {
    const h = contextsHtml({ items });
    const links = [...h.matchAll(/<a class="dn-ctx-row" href="([^"]*)" data-context="([^"]*)"([^>]*)>/g)];
    expect(links.map((l) => l[2])).toEqual(["den", "projects", "p-a&amp;b"]);
    expect(links[2][1]).toBe("/settings?settings=general&amp;project=a");
    expect(links[0][3]).toContain('aria-current="true"');
    expect(h).toContain('<nav class="dn-ctx-list" aria-label="Settings for">');
    expect(h).toContain('<p class="dn-cap dn-ctx-cap" aria-hidden="true">Settings for</p>');
    expect(h).toMatch(/<option value="\/settings\?settings=general" data-context="den" selected>This Den<\/option>/);
    expect(h).toContain(">A &amp; B</option>");
    expect(h).toContain('<span class="sr">Settings for</span><select data-context-pick>');
  });
  it("uses the kit's words, sits above search in the pop-up, and is empty with no items", () => {
    expect(contextsHtml({ items }, "ja")).toContain('aria-label="設定の対象"');
    expect(contextsHtml({ items }, "es")).toContain('<span class="sr">Ajustes de</span>');
    expect(contextsHtml({ items: [] })).toBe("");
    const h = dialogNavHtml({ ...spec(), contexts: { items, add: { label: "New project", href: "/new?a=1&b=2" } } });
    expect(h.indexOf('class="dn-search"')).toBeLessThan(h.indexOf('class="dn-ctx"'));
    expect(h.indexOf('class="dn-ctx"')).toBeLessThan(h.indexOf('class="dn-list"'));
    expect(h).toMatch(/<div class="dn-ctx-extra"><a class="den-btn ghost sm" href="\/new\?a=1&amp;b=2"[^>]*data-context-add[^>]*>\+ New project<\/a><\/div>/);
  });
  it("switches long sets (over 8) to the select, and escapes the caption", () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ id: `p${i}`, label: `P${i}`, href: `/p${i}` }));
    expect(contextsHtml({ items: many })).toContain('<div class="dn-ctx dn-ctx-many">');
    expect(contextsHtml({ items: many.slice(0, 8) })).toContain('<div class="dn-ctx">');
    expect(contextsHtml({ items, label: "A & <B>" })).toContain("A &amp; &lt;B&gt;</");
    expect(contextsHtml({ items, label: "A & <B>" })).not.toContain("<B>");
  });
  it("nests children under a group with a toggle, a filter, a scroll box and an optgroup", () => {
    const kids = Array.from({ length: 40 }, (_, i) => ({ id: `p${i}`, label: `Projet É${i}`, href: `/s?project=p${i}`, current: i === 7 }));
    const h = contextsHtml({ key: "settings", items: [{ id: "den", label: "This Den", href: "/s" }, { id: "all", label: "All projects", href: "/s?all=1", children: kids }] });
    expect(h).toContain('<div class="dn-ctx" data-ctx-key="settings">');
    expect(h).toContain('<div class="dn-ctx-grp" data-ctx-group="all">');
    expect(h).toContain('<button type="button" class="dn-ctx-tog" aria-expanded="false" aria-controls="dn-ctx-settings-all" aria-label="Show or hide All projects">');
    expect(h).toContain('<div class="dn-ctx-kids" id="dn-ctx-settings-all" role="group" aria-label="All projects"><input class="dn-ctx-q" type="search" placeholder="Filter projects"');
    expect(h.match(/class="dn-ctx-row dn-ctx-kid"/g)).toHaveLength(40);
    expect(h).toContain('data-q="projet e7" title="Projet É7" aria-current="true"');
    expect(h).toContain('<optgroup label="All projects"><option value="/s?project=p0" data-context="p0">Projet É0</option>');
    expect(h).not.toContain("dn-ctx-many");
    expect(contextsHtml({ items: [{ id: "a", label: "A", href: "/a", children: [], open: true, filterLabel: "Filtre" }] }, "ja")).toMatch(/dn-ctx-grp dn-ctx-open[\s\S]*aria-expanded="true"[\s\S]*placeholder="Filtre"/);
  });
});
