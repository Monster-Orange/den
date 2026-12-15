import * as path from "path";
import { fileURLToPath } from "url";
import { setupDependencies } from "../src/doctor/setup-deps-host.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

setupDependencies(
  ROOT,
  process.argv.slice(2).filter((a) => !a.startsWith("-")),
).catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
