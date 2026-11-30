import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const root = resolve(scriptDir, "..");
const source = resolve(root, "src/ui/server/public");
const target = resolve(root, "dist/src/ui/server/public");

if (!existsSync(source)) {
  throw new Error(`Web asset source directory not found: ${source}`);
}

mkdirSync(dirname(target), { recursive: true });
rmSync(target, { recursive: true, force: true });
cpSync(source, target, { recursive: true });

console.log(`Copied web assets to ${target}`);

for (const d of readdirSync(resolve(root, "src"), { withFileTypes: true })) {
  const ui = resolve(root, "src", d.name, "ui");
  if (!d.isDirectory() || d.name === "ui" || !existsSync(ui)) continue;
  const to = resolve(root, "dist/src", d.name, "ui");
  rmSync(to, { recursive: true, force: true });
  mkdirSync(dirname(to), { recursive: true });
  cpSync(ui, to, { recursive: true });
  console.log(`Copied ${d.name}'s browser files to ${to}`);
}
