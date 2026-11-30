import { afterAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { shimTarget } from "../helpers/source-dirs.js";

const PUBLIC = path.join(process.cwd(), "src", "ui", "server", "public");

const KEPT: Record<string, string> = {
  "health-rollup.js":
    "the server serves rollup-rule.js at /health-rollup.js, and dist-smoke checks it byte for byte",
};

function shims(dir: string): string[] {
  const walk = (d: string): string[] =>
    fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
      const p = path.join(d, e.name);
      if (e.isDirectory()) return walk(p);
      return /\.js$/.test(e.name) && shimTarget(p) ? [p] : [];
    });
  return walk(dir)
    .map((f) => path.relative(dir, f))
    .sort();
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "public-shims-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("public/ keeps no shim for a browser file that moved to src/<domain>/ui/", () => {
  it("finds a shim, even in a subfolder (the scan works)", () => {
    fs.mkdirSync(path.join(tmp, "i18n"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "page.js"), "export const x = 1;\n");
    fs.writeFileSync(
      path.join(tmp, "i18n", "moved.js"),
      'export * from "../../../../reports/ui/moved.js";\n',
    );
    expect(shims(tmp)).toEqual([path.join("i18n", "moved.js")]);
  });

  it("public/ holds no shim but the listed ones, so a test reading a moved page by name fails instead of reading one line", () => {
    expect(shims(PUBLIC)).toEqual(Object.keys(KEPT).sort());
  });
});
