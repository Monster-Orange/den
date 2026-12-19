import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import ts from "typescript";
import { until } from "./helpers/find.js";

const ROOT = path.resolve(__dirname, "../..");
const DIRS = ["tests", "gate", "packages"];
const SKIP = new Set(["node_modules", "dist", "fixtures", "coverage"]);
const PROMISE_TEXT = /\basync\b|\bfetch\s*\(|\bnew\s+Promise\b|\.then\s*\(/;

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP.has(e.name)) out.push(...sources(p));
    } else if (/\.[cm]?[jt]sx?$/.test(e.name)) out.push(p);
  }
  return out;
}

function promises(e: ts.Expression): boolean {
  if (ts.isParenthesizedExpression(e)) return promises(e.expression);
  if (ts.isConditionalExpression(e))
    return promises(e.whenTrue) || promises(e.whenFalse);
  if (ts.isBinaryExpression(e)) return promises(e.left) || promises(e.right);
  if (ts.isNewExpression(e)) return e.expression.getText() === "Promise";
  if (!ts.isCallExpression(e)) return false;
  const callee = e.expression.getText();
  return (
    callee === "fetch" ||
    callee.startsWith("Promise.") ||
    /\.(then|catch|finally)$/.test(callee)
  );
}

function returnsPromise(fn: ts.FunctionLikeDeclaration): boolean {
  if (ts.getCombinedModifierFlags(fn) & ts.ModifierFlags.Async) return true;
  const body = fn.body;
  if (!body) return false;
  if (!ts.isBlock(body)) return promises(body);
  let found = false;
  const visit = (n: ts.Node) => {
    if (ts.isFunctionLike(n)) return;
    if (ts.isReturnStatement(n) && n.expression && promises(n.expression))
      found = true;
    ts.forEachChild(n, visit);
  };
  ts.forEachChild(body, visit);
  return found;
}

function asyncWaits(name: string, text: string): number[] {
  const file = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);
  const named = new Map<string, ts.FunctionLikeDeclaration>();
  const calls: ts.CallExpression[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isFunctionDeclaration(n) && n.name) named.set(n.name.text, n);
    if (
      ts.isVariableDeclaration(n) &&
      ts.isIdentifier(n.name) &&
      n.initializer &&
      (ts.isArrowFunction(n.initializer) ||
        ts.isFunctionExpression(n.initializer))
    )
      named.set(n.name.text, n.initializer);
    if (
      ts.isCallExpression(n) &&
      ts.isPropertyAccessExpression(n.expression) &&
      n.expression.name.text === "waitForFunction"
    )
      calls.push(n);
    ts.forEachChild(n, visit);
  };
  visit(file);
  return calls
    .filter((call) => {
      const arg = call.arguments[0];
      if (!arg) return false;
      if (ts.isArrowFunction(arg) || ts.isFunctionExpression(arg))
        return returnsPromise(arg);
      if (ts.isStringLiteralLike(arg) || ts.isTemplateExpression(arg))
        return PROMISE_TEXT.test(arg.getText());
      const fn = ts.isIdentifier(arg) ? named.get(arg.text) : undefined;
      return fn ? returnsPromise(fn) : false;
    })
    .map(
      (call) => file.getLineAndCharacterOfPosition(call.getStart()).line + 1,
    );
}

describe("issue 3185: waitForFunction is never given a promise", () => {
  it.each([
    ["an async arrow", "await p.waitForFunction(async () => false);"],
    ["an async function", "await p.waitForFunction(async function () {});"],
    [
      "a returned fetch",
      "p.waitForFunction(() => fetch('/x').then((r) => r.ok));",
    ],
    [
      "a returned promise",
      "p.waitForFunction(() => { return new Promise((r) => r(false)); });",
    ],
    [
      "a named async function",
      "const ready = async () => false; p.waitForFunction(ready);",
    ],
    ["a string", "p.waitForFunction(\"fetch('/x').then((r) => r.ok)\");"],
  ])("finds %s (planted)", (_what, code) => {
    expect(asyncWaits("planted.ts", code)).toEqual([1]);
  });

  it("leaves a predicate that answers at once alone", () => {
    const code = `
p.waitForFunction(() => document.title === "x");
p.waitForFunction((n) => { [1].forEach(async () => {}); return n > 0; }, 1);
p.waitForFunction("window.ready === true");`;
    expect(asyncWaits("fine.ts", code)).toEqual([]);
  });

  it("no file under tests/, gate/ or packages/ has one", () => {
    const bad = DIRS.flatMap((d) => sources(path.join(ROOT, d))).flatMap(
      (f) => {
        const text = fs.readFileSync(f, "utf-8");
        if (!text.includes("waitForFunction")) return [];
        return asyncWaits(f, text).map((l) => `${path.relative(ROOT, f)}:${l}`);
      },
    );
    expect(bad).toEqual([]);
  });
});

describe("issue 3185: until() waits for the condition", () => {
  it("returns only once the check answers true", async () => {
    let asked = 0;
    await until("the third ask", async () => ++asked === 3, { every: 1 });
    expect(asked).toBe(3);
  });

  it("names what it waited for when the limit passes", async () => {
    await expect(
      until("never_true", async () => false, { timeout: 20, every: 1 }),
    ).rejects.toThrow("never_true");
  });
});
