import { cmdGate } from "../../../src/ui/cli/gate-command.js";
void cmdGate([
  "run",
  "--kind",
  "browser",
  "--label",
  "sleeper",
  "--",
  process.execPath,
  "-e",
  "console.error('sleeper ' + process.pid); setTimeout(() => {}, 60000)",
]).then((code) => process.exit(code));
