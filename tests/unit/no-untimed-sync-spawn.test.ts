import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import ts from "typescript";

const SYNC_SPAWNS = new Set(["spawnSync", "execSync", "execFileSync"]);
const ROOT = path.join(process.cwd(), "tests");
const SELF = path.join("tests", "unit", "no-untimed-sync-spawn.test.ts");

function testFiles(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...testFiles(p));
    else if (/\.(ts|tsx|js|mjs|cjs)$/.test(e.name)) out.push(p);
  }
  return out;
}

function calleeName(expr: ts.Expression): string | null {
  if (ts.isIdentifier(expr)) return expr.text;
  if (ts.isPropertyAccessExpression(expr)) return expr.name.text;
  return null;
}

function hasTimeout(arg: ts.Expression | undefined): boolean {
  if (!arg || !ts.isObjectLiteralExpression(arg)) return false;
  return arg.properties.some(
    (p) =>
      (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) &&
      ts.isIdentifier(p.name) &&
      p.name.text === "timeout" &&
      !(
        ts.isPropertyAssignment(p) &&
        ts.isNumericLiteral(p.initializer) &&
        Number(p.initializer.text) === 0
      ),
  );
}

export function untimedSyncSpawns(
  fileName: string,
  source: string,
): { line: number; call: string }[] {
  const sf = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  const found: { line: number; call: string }[] = [];
  const visit = (n: ts.Node): void => {
    if (ts.isCallExpression(n)) {
      const name = calleeName(n.expression);
      if (
        name &&
        SYNC_SPAWNS.has(name) &&
        !n.arguments.some((a) => ts.isSpreadElement(a))
      ) {
        const opts = n.arguments
          .slice(1)
          .reverse()
          .find((a) => ts.isObjectLiteralExpression(a));
        if (!hasTimeout(opts)) {
          found.push({
            line: sf.getLineAndCharacterOfPosition(n.getStart()).line + 1,
            call: name,
          });
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return found;
}

describe("a synchronous child process in a test always has a timeout", () => {
  it("flags a spawnSync, execSync or execFileSync call with no timeout", () => {
    const bad = `
      import { spawnSync, execSync, execFileSync } from "child_process";
      spawnSync("a", ["b"]);
      execSync("a", { encoding: "utf-8" });
      execFileSync("a", ["b"], { cwd: "/" });
      cp.spawnSync("a");
      spawnSync("a", [], { timeout: 0 });
    `;
    expect(untimedSyncSpawns("x.ts", bad).map((f) => f.call)).toEqual([
      "spawnSync",
      "execSync",
      "execFileSync",
      "spawnSync",
      "spawnSync",
    ]);
  });

  it("accepts a call that sets timeout", () => {
    const good = `
      spawnSync("a", ["b"], { timeout: 1000, killSignal: "SIGKILL" });
      execSync("a", { timeout });
      execFileSync("a", [], { cwd: "/", timeout: LIMIT });
    `;
    expect(untimedSyncSpawns("x.ts", good)).toEqual([]);
  });

  it("no test file starts a child synchronously without a timeout", () => {
    const offenders: string[] = [];
    for (const file of testFiles(ROOT)) {
      const rel = path.relative(process.cwd(), file);
      if (rel === SELF) continue;
      const src = fs.readFileSync(file, "utf-8");
      if (!/spawnSync|execSync|execFileSync/.test(src)) continue;
      for (const f of untimedSyncSpawns(rel, src))
        offenders.push(`${rel}:${f.line} ${f.call}`);
    }
    expect(offenders).toEqual([]);
  });
});
