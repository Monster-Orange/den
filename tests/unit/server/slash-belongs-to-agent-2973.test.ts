import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";

const SRC = path.join(process.cwd(), "src");
const CLAIM =
  /\.key\s*[!=]==?\s*["']\/["']|\bkey\s*:\s*["']\/["']|\.code\s*[!=]==?\s*["']Slash["']|\.keyCode\s*[!=]==?\s*191/;

function pages(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) return pages(f);
    return /\.(js|ts)$/.test(e.name) ? [f] : [];
  });
}

describe('issue 2973: "/" belongs to the agent', () => {
  const claims = pages(SRC).filter((f) =>
    CLAIM.test(fs.readFileSync(f, "utf-8")),
  );

  it("only the Settings page's search claims the slash key", () => {
    expect(claims.map((f) => path.relative(SRC, f))).toEqual([
      path.join("ui", "server", "public", "settings-page.js"),
    ]);
  });

  it("and it leaves the key alone in a text field, a terminal's input and a composer", () => {
    const text = fs.readFileSync(claims[0], "utf-8");
    const at = text.search(CLAIM);
    const handler = text.slice(at, text.indexOf("search.focus()", at));
    expect(handler).toContain("metaKey");
    expect(handler).toContain("isContentEditable");
    expect(handler).toMatch(/INPUT\|TEXTAREA\|SELECT/);
    expect(handler).toMatch(/return;/);
  });

  it("the agent composer and the terminal input handle no slash key", () => {
    for (const f of ["agent-composer.js", "term-input.js", "agents-panes.js"]) {
      const text = fs.readFileSync(
        path.join(SRC, "ui", "server", "public", f),
        "utf-8",
      );
      expect(text).not.toMatch(CLAIM);
    }
  });
});
