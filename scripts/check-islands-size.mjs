import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dir = resolve(root, "src/ui/server/public/islands");
const KB = 1024;
const budgets = {
  client: Number(process.env.DEN_ISLANDS_BUDGET_CLIENT) || 10 * KB,
  island: Number(process.env.DEN_ISLANDS_BUDGET_ISLAND) || 75 * KB,
};

const files = new Set(readdirSync(dir).filter((f) => f.endsWith(".js")));
const imports = (f) =>
  [
    ...readFileSync(resolve(dir, f), "utf8").matchAll(
      /from"\.\/([^"]+\.js)"|import"\.\/([^"]+\.js)"/g,
    ),
  ]
    .map((m) => m[1] ?? m[2])
    .filter((x) => files.has(x));

const closure = (entry) => {
  const seen = new Set();
  const walk = (f) => {
    if (seen.has(f)) return;
    seen.add(f);
    imports(f).forEach(walk);
  };
  walk(entry);
  return seen;
};
const gz = (set) =>
  [...set].reduce(
    (n, f) => n + gzipSync(readFileSync(resolve(dir, f)), { level: 9 }).length,
    0,
  );

const client = closure("query.js");
const entries = ["settings.js", "coach.js"];
const sizes = { client: gz(client) };
for (const e of entries)
  sizes[e.replace(/\.js$/, "")] = gz(
    new Set([...closure(e)].filter((f) => !client.has(f))),
  );
const budgetOf = (k) => budgets[k] ?? budgets.island;

const over = Object.keys(sizes).filter((k) => sizes[k] > budgetOf(k));
for (const k of over)
  console.error(
    `islands: the ${k} is ${sizes[k]} bytes gzipped, over its ${budgetOf(k)} budget`,
  );
console.log(JSON.stringify(sizes));
process.exit(over.length ? 1 : 0);
