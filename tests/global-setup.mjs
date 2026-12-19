import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { fileURLToPath } from "url";
import { alive, reap } from "./child-reaper.mjs";
import { checkDeps } from "./deps-check.js";
import { stripInstallEnv } from "./install-env.js";
import tmpLeaksModule from "./tmp-leaks.cjs";

const STUB_BINS = [
  "claude",
  "codex",
  "gemini",
  "grok",
  "agy",
  "gh",
  "launchctl",
];
const OPENERS = ["open", "osascript", "xdg-open", "x-www-browser", "op"];
const OPENER_SHIM = `#!/bin/sh
# A test tripwire (tests/tripwire.ts): this program never runs in a test.
a="\${1%%\\?*}"
printf '%s %s\\n' "$(basename "$0")" "$(printf '%s' "$a" | head -c 120 | tr '\\n' ' ')" >> "$(dirname "$0")/../opener-calls-\${JEST_WORKER_ID:-0}.log"
exit 1
`;

const OPCTL_SHIM = `#!/bin/sh
if [ "$1" = container ] && [ "$2" = ls ]; then exit 0; fi
${OPENER_SHIM.split("\n").slice(1).join("\n")}`;

const SENTINEL_BINS = [
  "claude",
  "op",
  "doppler",
  "security",
  "launchctl",
  "sudo",
  "mkcert",
  "gh",
];
const SENTINEL_STUB = `#!/bin/sh
# The real-CLI sentinel (tests/sentinel.ts): a test reached this machine's
# program. Name and argv only, never stdin. DEN_SENTINEL_WORKER: the
# worker of a spawn whose env left JEST_WORKER_ID out (sentinel.ts).
printf '%s %s\\n' "$(basename "$0")" "$*" | tr -d '\\r' >> "$(dirname "$0")/../sentinel-calls-\${DEN_SENTINEL_WORKER:-\${JEST_WORKER_ID:-0}}.log"
exit 99
`;

function ensureIslands(root) {
  const built = path.join(root, "src/ui/server/public/islands/settings.js");
  if (fs.existsSync(built)) return;
  execFileSync(
    process.execPath,
    [path.join(root, "scripts/build-islands.mjs")],
    { timeout: 300_000, killSignal: "SIGKILL", cwd: root, stdio: "inherit" },
  );
}

export default function globalSetup() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  checkDeps(root);
  ensureIslands(root);
  const gone = stripInstallEnv(process.env);
  if (gone.length)
    process.stderr.write(
      `[jest] left out the running install's ${gone.join(", ")} (issue 1036)\n`,
    );
  process.env.DEN_TEST_RUN = String(process.pid);
  const killed = reap((r) => !alive(Number(r.run)) && !alive(Number(r.owner)));
  if (killed.length)
    process.stderr.write(
      `[jest] stopped ${killed.length} test server group(s) an earlier run left behind\n`,
    );
  tmpLeaksModule.sweepRunDirs(os.tmpdir(), alive);
  const stubs = path.join(
    tmpLeaksModule.runDir(os.tmpdir(), process.pid),
    "no-vendor-cli",
  );
  fs.mkdirSync(stubs, { recursive: true });
  for (const bin of STUB_BINS)
    fs.writeFileSync(path.join(stubs, bin), "#!/bin/sh\nexit 127\n", {
      mode: 0o755,
    });
  for (const bin of OPENERS)
    fs.writeFileSync(path.join(stubs, bin), OPENER_SHIM, { mode: 0o755 });
  fs.writeFileSync(path.join(stubs, "opctl"), OPCTL_SHIM, { mode: 0o755 });
  const sentinel = path.join(path.dirname(stubs), "sentinel");
  fs.mkdirSync(sentinel, { recursive: true });
  for (const bin of SENTINEL_BINS)
    fs.writeFileSync(path.join(sentinel, bin), SENTINEL_STUB, { mode: 0o755 });
  process.env.PATH = [
    stubs,
    sentinel,
    process.env.PATH ?? "/usr/bin:/bin",
  ].join(path.delimiter);
  process.env.DEN_TEST_GLOBAL_STUBS = stubs;
  process.env.DEN_TEST_SENTINEL = sentinel;
  process.env.DEN_SYSTEM_SUDO = path.join(sentinel, "sudo");
}
