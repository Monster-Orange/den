import { describe, expect, it } from "@jest/globals";
import {
  DIALOG_NAV_WORDS,
  dialogNavHtml,
} from "../../../packages/den-ui/src/dialog-nav.js";

const GROUPS = [
  {
    label: "Yours",
    panes: [
      { id: "a", title: "Alpha", icon: "page", html: "<p data-probe></p>" },
      { id: "b", title: "Beta", desc: "About beta" },
      { id: "c", title: "Gamma", lazy: true, html: "<p data-late></p>" },
    ],
  },
];

const spec = (over: Record<string, unknown> = {}) => ({
  title: "Things",
  groups: GROUPS,
  ...over,
});

const tags = (html: string, re: RegExp) =>
  [...html.matchAll(re)].map((m) => m[0]);
const attr = (tag: string, name: string) =>
  tag.match(new RegExp(` ${name}(?:="([^"]*)")?(?=[ >])`))?.[1] ??
  (new RegExp(` ${name}(?=[ >])`).test(tag) ? "" : null);
const sections = (html: string) =>
  [...html.matchAll(/<section ([^>]*)>([\s\S]*?)<\/section>/g)].map((m) => ({
    tag: `<section ${m[1]}>`,
    body: m[2]!,
  }));
const section = (html: string, id: string) =>
  sections(html).find((s) => attr(s.tag, "data-dn-pane") === id)!;
const rows = (html: string) => tags(html, /<a class="dn-row"[^>]*>/g);
const dialogTag = (html: string) => html.match(/^<dialog [^>]*>/)![0];

const holes = (s: string) =>
  [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("den-ui dialog-nav: the markup", () => {
  it("one section per pane; only the open one shown; an unknown open falls back to the first", () => {
    const html = dialogNavHtml(spec({ open: "b" }));
    expect(sections(html).map((s) => attr(s.tag, "data-dn-pane"))).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(
      sections(html).map((s) => [
        attr(s.tag, "data-dn-pane"),
        attr(s.tag, "hidden"),
      ]),
    ).toEqual([
      ["a", ""],
      ["b", null],
      ["c", ""],
    ]);
    const fell = dialogNavHtml(spec({ open: "nope" }));
    expect(attr(section(fell, "a").tag, "hidden")).toBeNull();
    expect(attr(section(fell, "b").tag, "hidden")).toBe("");
  });

  it("a pane's html is in its body; a lazy pane's body is empty until it loads", () => {
    const html = dialogNavHtml(spec());
    expect(section(html, "a").body).toContain("<p data-probe></p>");
    expect(attr(section(html, "c").tag, "data-dn-lazy")).toBe("");
    expect(section(html, "c").body).not.toContain("data-late");
    expect(attr(section(html, "a").tag, "data-dn-lazy")).toBeNull();
  });

  it("a nav row per pane: data-dn-pane, the param in its href with at dropped, aria-current on the open one, text only", () => {
    const html = dialogNavHtml(
      spec({ open: "b", param: "set", href: "/p?x=1&at=z#h" }),
    );
    expect(
      rows(html).map((r) => [
        attr(r, "data-dn-pane"),
        attr(r, "href"),
        attr(r, "aria-current"),
      ]),
    ).toEqual(
      [
        ["a", "/p?x=1&amp;set=a#h"],
        ["b", "/p?x=1&amp;set=b#h"],
        ["c", "/p?x=1&amp;set=c#h"],
      ].map(([id, href]) => [id, href, id === "b" ? "true" : null]),
    );
    const closes = tags(html, /<a [^>]*data-dn-close[^>]*>/g);
    expect(closes.length).toBe(4);
    expect(new Set(closes.map((c) => attr(c, "href")))).toEqual(
      new Set(["/p?x=1#h"]),
    );
    expect(attr(dialogTag(html), "data-dn-param")).toBe("set");
    const rail = html.slice(html.indexOf("<nav "), html.indexOf("</nav>"));
    expect(rail).not.toContain("<svg");
    expect(
      rows(html).map((r) =>
        html.slice(html.indexOf(r) + r.length).replace(/<\/a>[\s\S]*$/, ""),
      ),
    ).toEqual(
      ["Alpha", "Beta", "Gamma"].map(
        (t) =>
          `<span class="dn-row-t">${t}</span><span class="dn-chev" aria-hidden="true">›</span>`,
      ),
    );
  });

  it("Close is a ✕ icon button named by the kit's close word, in the header and each pane's head, still a link that closes", () => {
    for (const lang of ["en", "es", "ja"] as const) {
      const html = dialogNavHtml(spec({ lang, href: "/p?settings=a" }));
      const closes = [
        ...html.matchAll(/<a ([^>]*data-dn-close[^>]*)>([\s\S]*?)<\/a>/g),
      ];
      expect(closes.length).toBe(4);
      for (const [, tag, text] of closes) {
        expect([lang, text]).toEqual([
          lang,
          '<span aria-hidden="true">✕</span>',
        ]);
        expect(attr(`<a ${tag}>`, "aria-label")).toBe(
          DIALOG_NAV_WORDS[lang]!.close,
        );
        expect(attr(`<a ${tag}>`, "href")).toBe("/p");
        expect(attr(`<a ${tag}>`, "class")!.split(" ")).toEqual(
          expect.arrayContaining(["den-btn", "ghost", "icon"]),
        );
      }
    }
  });

  it("a pane's description is a line under its title in the pane's head", () => {
    const head = (html: string, id: string) =>
      section(html, id).body.match(/<header [^>]*>([\s\S]*?)<\/header>/)![1]!;
    const html = dialogNavHtml(spec());
    expect(head(html, "b")).toMatch(
      /<h3 [^>]*>Beta<\/h3>[\s\S]*<p class="dn-pane-d">About beta<\/p>$/,
    );
    expect(head(html, "a")).not.toContain("dn-pane-d");
  });

  it("the screen: pane when a pane is named, list when not; drawn open only when shown", () => {
    expect(
      attr(dialogTag(dialogNavHtml(spec({ open: "a" }))), "data-dn-screen"),
    ).toBe("pane");
    const list = dialogTag(dialogNavHtml(spec()));
    expect(attr(list, "data-dn-screen")).toBe("list");
    expect(attr(list, "open")).toBe("");
    expect(
      attr(dialogTag(dialogNavHtml(spec({ shown: false }))), "open"),
    ).toBeNull();
  });

  it("the search box: data-dn-search, its placeholder by kind and language", () => {
    const box = (over: Record<string, unknown>) =>
      tags(dialogNavHtml(spec(over)), /<input [^>]*data-dn-search[^>]*>/g);
    const ph = (over: Record<string, unknown>) =>
      box(over).map((b) => [attr(b, "placeholder"), attr(b, "aria-label")]);
    expect(ph({})).toEqual([
      [
        DIALOG_NAV_WORDS.en!.searchSettings,
        DIALOG_NAV_WORDS.en!.searchSettings,
      ],
    ]);
    expect(ph({ kind: "account", lang: "es" })).toEqual([
      [DIALOG_NAV_WORDS.es!.searchAccount, DIALOG_NAV_WORDS.es!.searchAccount],
    ]);
    expect(box({}).map((b) => attr(b, "type"))).toEqual(["search"]);
  });

  it("foot links: the cross link's label by kind, foot links without an href dropped, no foot without either", () => {
    const foot = (over: Record<string, unknown>) =>
      tags(dialogNavHtml(spec(over)), /<a class="dn-cross"[^>]*>[^<]*<\/a>/g);
    expect(foot({})).toEqual([]);
    expect(dialogNavHtml(spec())).not.toContain('class="dn-foot"');
    const account = foot({
      kind: "account",
      cross: { href: "/settings" },
      foot: [
        { href: "/help", label: "Help" },
        { href: "", label: "Gone" },
        { label: "Also gone" },
      ],
    });
    expect(
      account.map((a) => [attr(a, "href"), attr(a, "data-dn-cross")]),
    ).toEqual([
      ["/settings", ""],
      ["/help", null],
    ]);
    expect(account[0]).toContain(`>${DIALOG_NAV_WORDS.en!.toSettings}<`);
    const settings = foot({ cross: { href: "/acct" } });
    expect(settings[0]).toContain(`>${DIALOG_NAV_WORDS.en!.toAccount}<`);
  });

  it("read-only: the pane's line, then its body in a disabled fieldset; other panes a plain body", () => {
    const html = dialogNavHtml(
      spec({
        groups: [
          {
            panes: [
              {
                id: "ro",
                title: "Locked",
                readOnly: "RO-LINE",
                html: "<input id=x>",
              },
              { id: "rw", title: "Open", html: "<input id=y>" },
            ],
          },
        ],
      }),
    );
    expect(section(html, "ro").body).toMatch(
      /<p class="dn-ro">RO-LINE<\/p><fieldset class="dn-body" disabled><input id=x><\/fieldset>$/,
    );
    expect(section(html, "rw").body).toMatch(
      /<div class="dn-body"><input id=y><\/div>$/,
    );
    expect(section(html, "rw").body).not.toContain("dn-ro");
  });

  it("words: {x} values filled, an unknown one kept, words and lang over en", () => {
    const back = (over: Record<string, unknown>) =>
      tags(dialogNavHtml(spec(over)), /<a [^>]*data-dn-back[^>]*>/g).map((b) =>
        attr(b, "aria-label"),
      );
    expect(new Set(back({}))).toEqual(
      new Set([DIALOG_NAV_WORDS.en!.back.replace("{title}", "Things")]),
    );
    expect(new Set(back({ words: { back: "<{title}|{nope}>" } }))).toEqual(
      new Set(["&lt;Things|{nope}&gt;"]),
    );
    expect(new Set(back({ lang: "ja" }))).toEqual(
      new Set([DIALOG_NAV_WORDS.ja!.back.replace("{title}", "Things")]),
    );
    expect(new Set(back({ lang: "xx" }))).toEqual(new Set(back({})));
  });

  it("en, es and ja have the same keys and the same {placeholders}", () => {
    const w = DIALOG_NAV_WORDS;
    const en = Object.keys(w.en!).sort();
    expect(Object.keys(w).sort()).toEqual(["en", "es", "ja"]);
    for (const l of ["es", "ja"]) {
      expect([l, Object.keys(w[l]!).sort()]).toEqual([l, en]);
      for (const k of en)
        expect([l, k, holes(w[l]![k as keyof (typeof w)["en"]]!)]).toEqual([
          l,
          k,
          holes(w.en![k as keyof (typeof w)["en"]]),
        ]);
    }
  });

  it("a pane id and a label holding <\"&'> come out escaped", () => {
    const bad = `<"&'>`;
    const html = dialogNavHtml({
      title: "Things",
      groups: [{ label: bad, panes: [{ id: `x${bad}`, title: bad }] }],
    });
    expect(html).not.toContain(bad);
    expect(rows(html).map((r) => attr(r, "data-dn-pane"))).toEqual([
      "x&lt;&quot;&amp;&#39;&gt;",
    ]);
    expect(html).toContain(
      '<span class="dn-row-t">&lt;&quot;&amp;&#39;&gt;</span>',
    );
    expect(sections(html).map((x) => attr(x.tag, "data-dn-pane"))).toEqual([
      "x&lt;&quot;&amp;&#39;&gt;",
    ]);
    expect(html).toContain('<p class="dn-group">&lt;&quot;&amp;&#39;&gt;</p>');
  });
});
