#!/usr/bin/env node

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RESULTS_DIR = path.join(__dirname, "../results");

if (!fs.existsSync(RESULTS_DIR)) {
  fs.mkdirSync(RESULTS_DIR, { recursive: true });
}

const resultData = process.argv[2] ? JSON.parse(process.argv[2]) : null;

if (!resultData) {
  console.error(
    'Usage: node scripts/write-result.js \'{"timestamp":"...","pillar":"..."}\'',
  );
  process.exit(1);
}

const pillar = resultData.pillar || "synthetic";
const environment = resultData.environment || "local";
const filename = path.join(RESULTS_DIR, `${pillar}-${environment}.jsonl`);

const line = JSON.stringify(resultData) + "\n";
fs.appendFileSync(filename, line, "utf8");

console.log(`✓ Result written to ${filename}`);
