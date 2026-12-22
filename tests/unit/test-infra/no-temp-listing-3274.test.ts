import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";

const LISTS =
  /(?:readdir|readdirSync|opendir|opendirSync)\(\s*(?:(?:fs\.)?realpathSync\(\s*)?(?:os\.tmpdir\(\)|tmpdir\(\)|["'`]\/tmp["'`/]*)\s*\)?\s*[,)]/;

const testsDir = path.resolve(__dirname, "..", "..");

const sources = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return sources(full);
    return /\.(ts|tsx|mjs|cjs|js)$/.test(e.name) ? [full] : [];
  });

describe("issue 3274: no test lists the whole temp folder", () => {
  it("the scan sees each way of listing it", () => {
    for (const call of [
      "fs.readdirSync(os.tmpdir())",
      "readdirSync(tmpdir(), { withFileTypes: true })",
      'await fs.promises.readdir("/tmp")',
      "fs.opendirSync(fs.realpathSync(os.tmpdir()))",
    ])
      expect(LISTS.test(call)).toBe(true);
    expect(LISTS.test('fs.readdirSync(path.join(os.tmpdir(), "x"))')).toBe(
      false,
    );
  });

  it("no file under tests/ does", () => {
    const self = path.resolve(__filename);
    expect(
      sources(testsDir)
        .filter((f) => f !== self && LISTS.test(fs.readFileSync(f, "utf-8")))
        .map((f) => path.relative(testsDir, f)),
    ).toEqual([]);
  });
});
