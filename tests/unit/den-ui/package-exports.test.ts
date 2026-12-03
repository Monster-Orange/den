import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";

const PKG = path.join(process.cwd(), "packages", "den-ui");

const DEMO_ONLY = ["popups.js"];

describe("den-ui package exports", () => {
  it("keeps Den's pop-up gallery out of the exports, so importing the kit never installs its demo Report", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(PKG, "package.json"), "utf-8")) as { exports: Record<string, unknown> };
    const targets = JSON.stringify(Object.values(pkg.exports));
    for (const f of DEMO_ONLY) expect([f, targets.includes(f)]).toEqual([f, false]);
  });

  it("exports every .js and .css in src/, each to its own file", () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(PKG, "package.json"), "utf-8"),
    ) as { exports: Record<string, string | Record<string, string>> };
    const srcExports = Object.fromEntries(
      Object.entries(pkg.exports).filter(
        ([k]) =>
          !k.startsWith("./inventory") &&
          !k.endsWith("/*") &&
          !k.startsWith("./themes/"),
      ),
    ) as Record<string, string>;
    const files = fs
      .readdirSync(path.join(PKG, "src"))
      .filter((f) => /\.(js|css)$/.test(f) && !DEMO_ONLY.includes(f))
      .sort();
    const targets = Object.values(srcExports)
      .map((t) => t.replace(/^\.\/src\//, ""))
      .sort();
    expect(targets).toEqual(files);
    for (const [key, target] of Object.entries(srcExports)) {
      expect(fs.existsSync(path.join(PKG, target))).toBe(true);
      const base = path.basename(target);
      expect(key).toBe(
        base.endsWith(".css") ? `./${base}` : `./${base.replace(/\.js$/, "")}`,
      );
    }
  });

  it("exports each built theme in src/themes/ by its path (issue 788)", () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(PKG, "package.json"), "utf-8"),
    ) as { exports: Record<string, string> };
    const themes = fs
      .readdirSync(path.join(PKG, "src", "themes"))
      .filter((f) => f.endsWith(".css"))
      .sort();
    expect(themes.length).toBeGreaterThan(0);
    const exported = Object.entries(pkg.exports)
      .filter(([k]) => k.startsWith("./themes/"))
      .sort(([a], [b]) => a.localeCompare(b));
    expect(exported).toEqual(
      themes.map((f) => [`./themes/${f}`, `./src/themes/${f}`]),
    );
  });

  it("exports the marks and the site folder (issue 644), each a folder in src/", () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(PKG, "package.json"), "utf-8"),
    ) as { exports: Record<string, unknown> };
    for (const d of ["marks", "site"]) {
      expect(pkg.exports[`./${d}/*`]).toBe(`./src/${d}/*`);
      expect(fs.statSync(path.join(PKG, "src", d)).isDirectory()).toBe(true);
    }
  });

  it("exports the nav inventory, its types and its reference files", () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(PKG, "package.json"), "utf-8"),
    ) as {
      exports: Record<string, string | Record<string, string>>;
      files: string[];
    };
    const inv = pkg.exports["./inventory"] as Record<string, string>;
    expect(fs.existsSync(path.join(PKG, inv.default!))).toBe(true);
    expect(fs.existsSync(path.join(PKG, inv.types!))).toBe(true);
    expect(pkg.exports["./inventory/reference/*"]).toBe(
      "./inventory/reference/*",
    );
    expect(pkg.files).toContain("inventory/");
  });
});
