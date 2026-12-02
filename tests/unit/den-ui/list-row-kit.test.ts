import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { listRowHtml, listRowsHtml } from "../../../packages/den-ui/src/list-row.js";

const SRC = path.join(__dirname, "../../../packages/den-ui/src");
const b = (t: string) => `<span class="pill">${t}</span>`;

describe("den-ui list row", () => {
  it("links the row, escapes the title and keeps it whole in title=", () => {
    const h = listRowHtml({ title: `A "long" <name> & more`, href: "/r?a=1&b=2" });
    expect(h).toMatch(/^<li class="den-lrow"><a class="den-lrow-a" href="\/r\?a=1&amp;b=2" title="A &quot;long&quot; &lt;name&gt; &amp; more">/);
    expect(h).toContain('<span class="den-lrow-t">A &quot;long&quot; &lt;name&gt; &amp; more</span>');
  });
  it("puts kind, ref and three badges on the meta line, the rest as +N", () => {
    const h = listRowHtml({ title: "T", href: "/i", kind: b("Issue"), ref: "den#12", badges: [b("Open"), b("P1"), b("ux"), b("ward"), b("a&b")] });
    const meta = h.match(/<span class="den-lrow-meta">(.*?)<\/span><\/a>/)?.[1] ?? "";
    expect(meta.indexOf("Issue")).toBeLessThan(meta.indexOf("den#12"));
    expect(meta).toContain(b("ux"));
    expect(meta).not.toContain(b("ward"));
    expect(h).toContain('<span class="den-lrow-more" title="ward, a&amp;b" aria-label="2 more">+2</span>');
  });
  it("shows no +N for three or fewer, and no meta line when empty", () => {
    expect(listRowHtml({ title: "T", badges: [b("1"), b("2"), b("3")] })).not.toContain("den-lrow-more");
    expect(listRowHtml({ title: "T" })).not.toContain("den-lrow-meta");
  });
  it("has one reason line, extra inside the link and end outside it", () => {
    const h = listRowHtml({ title: "T", href: "/x", reason: "Mentioned by <b>you</b>", extra: "<span>w</span>", end: "<button>Remove</button>" });
    expect(h).toContain('<span class="den-lrow-why">Mentioned by <b>you</b></span><span>w</span></a><span class="den-lrow-end"><button>Remove</button></span></li>');
    expect(h).toContain('class="den-lrow den-lrow-has-end"');
  });
  it("words +N in the page's language, renders a div or a list, and drops unsafe attrs", () => {
    expect(listRowHtml({ title: "T", lang: "ja", badges: ["a", "b", "c", "d"] })).toContain('aria-label="他 1 件"');
    expect(listRowHtml({ title: "T", as: "div", attrs: { "data-id": "7", onclick: "x" } as never })).toMatch(/^<div class="den-lrow" data-id="7"><div class="den-lrow-a"/);
    expect(listRowsHtml([{ title: "A" }, { title: "B" }], { label: "Related" })).toMatch(/^<ul class="den-lrows" aria-label="Related"><li /);
  });
  it("with badgesInline, draws the badges on the title's line, after the name", () => {
    const h = listRowHtml({ title: "be-dev", badges: ['<span class="b">built-in</span>'], kind: "persona", reason: "Writes code" });
    const inline = listRowHtml({ title: "be-dev", badges: ['<span class="b">built-in</span>'], kind: "persona", reason: "Writes code", badgesInline: true });
    expect(h).toMatch(/<span class="den-lrow-meta">persona<span class="b">built-in<\/span><\/span>/);
    expect(inline).toMatch(/<span class="den-lrow-h"><span class="den-lrow-t">be-dev<\/span><span class="b">built-in<\/span><\/span><span class="den-lrow-meta">persona<\/span><span class="den-lrow-why">Writes code<\/span>/);
  });

  it("is exported, typed and styled", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(SRC, "../package.json"), "utf8"));
    expect(pkg.exports["./list-row"]).toBe("./src/list-row.js");
    expect(fs.readFileSync(path.join(SRC, "list-row.d.ts"), "utf8")).toContain("function listRowHtml");
    expect(fs.readFileSync(path.join(SRC, "list-row.css"), "utf8")).toMatch(/-webkit-line-clamp: 2/);
  });
});
