import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";

const root = path.resolve(__dirname, "..", "..", "..");
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");
const TEMPLATE = "docs/den-mock-template.html";
const KIT =
  /^https:\/\/cdn\.jsdelivr\.net\/npm\/@monster-orange\/den-ui@\d+\.\d+\.\d+\/src\//;
const FILES = ["tokens.css", "fonts.css", "base.css"];

function links(html: string): string[] {
  return [...html.matchAll(/<link\b[^>]*>/gi)]
    .map((m) => /href="([^"]+)"/.exec(m[0])?.[1] ?? "")
    .filter(Boolean);
}

describe("2996: the Den mock template loads den-ui's real colours", () => {
  it("links the kit's tokens, fonts and base, pinned to one version, in that order", () => {
    const hrefs = links(read(TEMPLATE));
    const kit = hrefs.filter((h) => KIT.test(h));
    expect(kit.map((h) => h.split("/src/")[1])).toEqual(FILES);
    expect(new Set(kit.map((h) => /den-ui@([^/]+)/.exec(h)![1])).size).toBe(1);
  });

  it("defines no colour and no font of its own", () => {
    const html = read(TEMPLATE);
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
    const html = read(TEMPLATE);
    expect(html).not.toMatch(/data-mode\s*=\s*"(light|dark)"/);
    expect(html).not.toMatch(/color-scheme/i);
  });

  it("is named in the server agent's pack and in docs/hub.md", () => {
    const name = path.basename(TEMPLATE);
    expect(read("src/shared/agents/server-pack/server.md")).toContain(name);
    expect(read("docs/hub.md")).toContain(name);
  });
});
