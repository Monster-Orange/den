import { cmdGate } from "../../../src/gate/cli/gate-command.js";

const worker =
  (process.env.REAP_STUBBORN === "1"
    ? "process.on('SIGTERM', () => {});"
    : "") + "setInterval(() => {}, 1000);";
const command = [
  "const { spawn } = require('child_process');",
  `const w = [0, 1, 2].map(() => spawn(process.execPath, ['-e', ${JSON.stringify(worker)}], { stdio: 'ignore' }));`,
  "console.error('workers ' + process.pid + ' ' + w.map((k) => k.pid).join(','));",
  process.env.REAP_MODE === "exit"
    ? "setTimeout(() => process.exit(0), 300);"
    : "setInterval(() => {}, 1000);",
].join("\n");

void cmdGate([
  "run",
  "--kind",
  "cpu",
  "--label",
  "reaper",
  "--",
  process.execPath,
  "-e",
  command,
]).then((code) => process.exit(code));
