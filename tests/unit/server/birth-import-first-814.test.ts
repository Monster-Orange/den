import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";

const FILE =
  process.env.DEN_BIRTH_FILE ??
  path.resolve(__dirname, "../../../src/ui/server/index.ts");

function importsOf(src: string): string[] {
  const out: string[] = [];
  const re = /^import\s+(?:type\s+)?(?:[^;]*?\s+from\s+)?["']([^"']+)["'];/gms;
  for (const m of src.matchAll(re)) out.push(m[1]);
  return out;
}

describe("issue 814: index.ts imports the test-install birth first", () => {
  it("its first import is test-installs/test-install-birth.js", () => {
    const first = importsOf(fs.readFileSync(FILE, "utf-8"))[0];
    expect(first).toBe("../../test-installs/test-install-birth.js");
  });

  it("the parser reads multi-line imports in order", () => {
    expect(
      importsOf(
        'import {\n  a,\n  b,\n} from "./x.js";\nimport { c } from "./y.js";\nimport "./z.js";\n',
      ),
    ).toEqual(["./x.js", "./y.js", "./z.js"]);
  });
});
