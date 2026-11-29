#!/usr/bin/env node
import { main } from "./filed-text-scan.js";

try {
  process.exitCode = main(process.argv.slice(2));
} catch (e) {
  console.error(`filed-text scan: ${String(e?.message ?? e).split("\n")[0]}`);
  process.exitCode = 1;
}
