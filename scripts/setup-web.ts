import * as path from "path";
import { fileURLToPath } from "url";
import { setupWeb } from "../src/doctor/setup-web-host.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

setupWeb(ROOT).then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  },
);
