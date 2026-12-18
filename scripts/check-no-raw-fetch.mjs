import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const roots = process.argv.slice(2);
if (!roots.length) {
  console.error("check-no-raw-fetch: give the folders to check");
  process.exit(2);
}

const RAW =
  /(^|[^.\w])fetch\s*\(|new\s+XMLHttpRequest\b|from\s+["']axios["']|new\s+EventSource\b/;
const files = (dir) =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory()
      ? files(p)
      : /\.(tsx?|jsx?|mjs)$/.test(n)
        ? [p]
        : [];
  });

const found = [];
for (const root of roots)
  for (const f of files(resolve(root)))
    readFileSync(f, "utf8")
      .split("\n")
      .forEach((line, i) => {
        if (RAW.test(line)) found.push(`${f}:${i + 1}: ${line.trim()}`);
      });

for (const x of found)
  console.error(`raw fetch outside the shared client: ${x}`);
process.exit(found.length ? 1 : 0);
