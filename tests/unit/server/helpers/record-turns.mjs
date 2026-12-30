import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";

const out = path.join(process.env.DEN_HOME, "record-turns.json");
const rename = fs.renameSync;
const seen = new Set();
let open = 0;
let most = 0;

fs.renameSync = (from, to) => {
  rename(from, to);
  const name = path.basename(String(to));
  if (!/^old\d+\.json$/.test(name)) return;
  if (!open) setImmediate(() => (open = 0));
  most = Math.max(most, ++open);
  seen.add(name);
  fs.writeFileSync(`${out}.tmp`, JSON.stringify({ most, records: seen.size }));
  rename(`${out}.tmp`, out);
};
syncBuiltinESMExports();
