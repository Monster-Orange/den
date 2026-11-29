#!/usr/bin/env node
import * as fs from "node:fs";
import * as path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const RUNS_NPM =
  /(?:^|[(,]\s*)["'`]npm["'`]\s*(?:,|$)|exec(?:Sync)?\(\s*["'`]npm /m;

const isBrowser = (f) => /\.browser\.test\.ts$/.test(f);

export function versionSensitive(file, text) {
  if (!/\.test\.ts$/.test(file) || isBrowser(file)) return false;
  if (file.startsWith("tests/unit/scripts/")) return true;
  return RUNS_NPM.test(text);
}

export function node22Tests(affected, tests) {
  const all = affected[0] === "ALL";
  const want = new Set(affected);
  return tests
    .filter(({ file }) => all || want.has(file))
    .filter(({ file, text }) => versionSensitive(file, text))
    .map(({ file }) => file)
    .sort();
}

function main(argv) {
  const [list, ...rest] = argv;
  if (!list) {
    console.error(
      "usage: node scripts/node22-tests.mjs <affected.txt> [--out <file>]",
    );
    return 2;
  }
  const out = rest[0] === "--out" ? rest[1] : null;
  const affected = fs
    .readFileSync(list, "utf-8")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const files = execFileSync("git", ["ls-files", "tests"], {
    encoding: "utf-8",
  })
    .split("\n")
    .filter((f) => /\.test\.ts$/.test(f) && fs.existsSync(f));
  const picked = node22Tests(
    affected,
    files.map((file) => ({ file, text: fs.readFileSync(file, "utf-8") })),
  );
  const text = picked.length ? `${picked.join("\n")}\n` : "";
  if (out) fs.writeFileSync(out, text);
  else process.stdout.write(text);
  return 0;
}

if (path.resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url))
  process.exit(main(process.argv.slice(2)));
