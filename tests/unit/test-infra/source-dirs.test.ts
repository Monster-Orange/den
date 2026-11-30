import { afterAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { domainDirs, realFile, sourceFiles } from "../helpers/source-dirs.js";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "source-dirs-"));
const put = (rel: string, text: string) => {
  const f = path.join(root, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text);
};
put("src/ui/server/index.ts", "export const stays = 1;\n");
put("src/ui/server/moved.ts", 'export * from "../../dom/moved.js";\n');
put("src/dom/moved.ts", "export const MOVED = 1;\n");
put("src/dom/new-routes.ts", "export const NEW = 1;\n");
put("src/dom/cli/deep.ts", "export const DEEP = 1;\n");
put("src/dom/back.ts", 'export * from "../ui/server/index.js";\n');
put("src/pillars/old.ts", "export const PILLAR = 1;\n");
put("src/ui/server/chain.ts", 'export * from "../../dom/hop.js";\n');
put("src/dom/hop.ts", 'export * from "./moved.js";\n');
put("src/ui/server/loop.ts", 'export * from "./loop.js";\n');
put(
  "src/ui/cli/two-line.ts",
  'export * from "../../dom/moved.js";\nexport { default } from "../../dom/moved.js";\n',
);
put(
  "src/ui/cli/barrel.ts",
  'export * from "../../dom/moved.js";\nexport * from "../../dom/new-routes.js";\n',
);
put(
  "src/ui/cli/named.ts",
  'export { MOVED as M } from "../../dom/moved.js";\n',
);
put(
  "src/ui/cli/mixed.ts",
  'export * from "../../dom/moved.js";\nexport const OWN = 1;\n',
);
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const rel = (fs_: string[]) => fs_.map((f) => path.relative(root, f));
const SERVER = path.join(root, "src", "ui", "server");

describe("source-dirs: a test's scan follows files that moved into a domain", () => {
  it("a plain listing of the old folder sees only the moved file's shim", () => {
    const texts = fs
      .readdirSync(SERVER)
      .map((f) => fs.readFileSync(path.join(SERVER, f), "utf-8"))
      .join("\n");
    expect(texts).not.toContain("MOVED");
  });

  it("sourceFiles reads the moved file in place of its shim", () => {
    expect(rel(sourceFiles(SERVER, { match: /\.ts$/ }))).toEqual([
      "src/dom/moved.ts",
      "src/ui/server/index.ts",
      "src/ui/server/loop.ts",
    ]);
  });

  it("with domains, it adds every real file in each domain folder, but not pillars, scripts or shims", () => {
    expect(
      rel(sourceFiles(SERVER, { match: /\.ts$/, domains: true, root })),
    ).toEqual([
      "src/dom/cli/deep.ts",
      "src/dom/moved.ts",
      "src/dom/new-routes.ts",
      "src/ui/server/index.ts",
      "src/ui/server/loop.ts",
    ]);
    expect(rel(domainDirs(root))).toEqual(["src/dom"]);
  });

  it("realFile follows a chain of shims, and stops on a loop", () => {
    expect(rel([realFile(path.join(SERVER, "chain.ts"))])).toEqual([
      "src/dom/moved.ts",
    ]);
    expect(rel([realFile(path.join(SERVER, "loop.ts"))])).toEqual([
      "src/ui/server/loop.ts",
    ]);
    expect(rel([realFile(path.join(SERVER, "index.ts"))])).toEqual([
      "src/ui/server/index.ts",
    ]);
  });

  it("a shim of several export-from lines to one file counts; a barrel or a file with its own code does not", () => {
    const real = (f: string) =>
      rel([realFile(path.join(root, "src", "ui", "cli", f))])[0];
    expect(real("two-line.ts")).toBe("src/dom/moved.ts");
    expect(real("named.ts")).toBe("src/dom/moved.ts");
    expect(real("mixed.ts")).toBe("src/ui/cli/mixed.ts");
    expect(real("barrel.ts")).toBe("src/ui/cli/barrel.ts");
  });
});
