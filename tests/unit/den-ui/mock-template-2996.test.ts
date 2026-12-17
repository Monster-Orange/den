import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";

const root = path.resolve(__dirname, "..", "..", "..");
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");
const TEMPLATE = "docs/den-mock-template.html";
const gen = require(path.join(root, "scripts", "mock-template.cjs"));
const NAMES: string[] = gen.NAMES;

const own = (html: string) =>
  html.replace(/<style data-den-ui="[a-z]+">[\s\S]*?<\/style>/g, "");
const defined = (css: string) =>
  new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1]));

describe("2996: the Den mock template loads den-ui's real colours", () => {
  it("carries the kit's tokens, fonts and base inline, in that order, with no link to a CDN", () => {
    const html = read(TEMPLATE);
    const found = [...html.matchAll(/<style data-den-ui="([a-z]+)">/g)].map(
      (m) => m[1],
    );
    expect(found).toEqual(NAMES);
    expect(html).not.toMatch(/<link\b/i);
  });

  it("holds exactly the installed package's text, so a stale copy fails", () => {
    const html = read(TEMPLATE);
    for (const name of NAMES) {
      expect(html).toContain(gen.block(name));
    }
    expect(gen.render(html)).toBe(html);
  });

  it("points the font files at the pinned package version", () => {
    const fonts = gen.block("fonts");
    const urls = [...fonts.matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1]);
    expect(urls.length).toBeGreaterThan(0);
    for (const u of urls)
      expect(
        u.startsWith(
          `https://cdn.jsdelivr.net/npm/@monster-orange/den-ui@${gen.version()}/src/`,
        ),
      ).toBe(true);
  });

  it("uses only tokens that the kit's tokens.css defines", () => {
    const known = defined(gen.css("tokens"));
    const used = [
      ...own(read(TEMPLATE)).matchAll(/var\(\s*(--[a-z0-9-]+)/gi),
    ].map((m) => m[1]);
    expect(used.length).toBeGreaterThan(0);
    expect(used.filter((v) => !known.has(v))).toEqual([]);
  });

  it("defines no colour and no font of its own", () => {
    const html = own(read(TEMPLATE));
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(html).not.toMatch(
      /\b(rgba?|hsla?|oklch|oklab|lab|lch|color-mix)\s*\(/i,
    );
    expect(html).not.toMatch(/font-family\s*:/i);
    expect(html).not.toMatch(/@import|fonts\.googleapis/i);
    const custom = [...html.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1]);
    expect(custom).toEqual([]);
  });

  it("leaves light and dark to the kit's own mode switch", () => {
    const html = own(read(TEMPLATE));
    expect(html).not.toMatch(/data-mode\s*=\s*"(light|dark)"/);
    expect(html).not.toMatch(/color-scheme/i);
  });

  it("is named in the server agent's pack and in docs/hub.md", () => {
    const name = path.basename(TEMPLATE);
    expect(read("src/shared/agents/server-pack/server.md")).toContain(name);
    expect(read("docs/hub.md")).toContain(name);
  });
});
