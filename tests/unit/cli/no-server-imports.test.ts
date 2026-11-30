import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";

const SRC = path.resolve(__dirname, "../../../src");
const CLI = path.join(SRC, "ui", "cli");
const SERVER = path.join(SRC, "ui", "server");

function tsFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return tsFiles(p);
    return e.name.endsWith(".ts") ? [p] : [];
  });
}

const inside = (f: string, dir: string) => f.startsWith(dir + path.sep);

function cliFiles(): string[] {
  return tsFiles(SRC).filter(
    (f) =>
      !inside(f, SERVER) &&
      (inside(f, CLI) || /-(?:command|cli)\.ts$/.test(path.basename(f))),
  );
}

describe("the CLI imports no server module", () => {
  it("no CLI file, in src/ui/cli or a domain's *-command.ts or *-cli.ts, imports from src/ui/server", () => {
    const hits: string[] = [];
    for (const f of cliFiles()) {
      const src = fs.readFileSync(f, "utf8");
      const re = /(?:from|import)\s*\(?\s*["']([^"']+)["']/g;
      for (let m = re.exec(src); m; m = re.exec(src)) {
        const target = path.resolve(path.dirname(f), m[1]);
        if (inside(target, SERVER))
          hits.push(`${path.relative(SRC, f)} → ${m[1]}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it("the walk reaches a domain's CLI files outside src/ui/cli", () => {
    const outside = cliFiles().filter((f) => !inside(f, CLI));
    expect(outside.map((f) => path.relative(SRC, f))).toContain(
      path.join("agents", "deps-cli.ts"),
    );
  });
});
