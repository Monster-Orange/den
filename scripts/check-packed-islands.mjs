import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(resolve(here, "build-islands.mjs"), "utf-8");
const block = /entryPoints:\s*\{([^}]*)\}/.exec(source)?.[1] ?? "";
const entries = [...block.matchAll(/(\w+):\s*"/g)].map((m) => `${m[1]}.js`);
const tarball = process.argv[2];
if (!entries.length || !tarball) {
  console.error(entries.length ? "usage_tarball" : "no_island_entries");
  process.exit(2);
}

const PAGE_LOADS = /["'`]\/islands\/([\w.-]+\.(?:js|css))/g;
const CHUNK_LOADS = /(?:from|import)\s*\(?\s*["']\.\/([\w.-]+\.js)["']/g;
const root = mkdtempSync(join(tmpdir(), "den-packed-"));
const needed = new Set(entries);
const missing = [];
try {
  execFileSync("tar", ["-xzf", resolve(tarball), "-C", root]);
  const src = join(root, "package/src");
  const islands = join(src, "ui/server/public/islands");
  for (const f of readdirSync(src, { recursive: true }))
    if (f.endsWith(".js") && !join(src, f).startsWith(islands))
      for (const m of readFileSync(join(src, f), "utf-8").matchAll(PAGE_LOADS))
        needed.add(m[1]);
  for (const name of needed) {
    const file = join(islands, name);
    if (!existsSync(file)) missing.push(name);
    else
      for (const m of readFileSync(file, "utf-8").matchAll(CHUNK_LOADS))
        needed.add(m[1]);
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}

for (const name of missing) console.error(`missing_island ${name}`);
if (missing.length) process.exit(1);
console.log(`Packed islands: ${needed.size} files`);
