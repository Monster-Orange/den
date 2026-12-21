import { afterAll, expect } from "@jest/globals";
import childProcess from "child_process";
import { guardSpawns, sentinelCalls, sentinelMark } from "./sentinel";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { scrubSecretEnv } from "./scrub-env";
import {
  armTripwire,
  configLocalChanges,
  configLocalSnapshot,
  tripwireCalls,
} from "./tripwire";
import {
  armWriteGuard,
  linkedModulesEntry,
  writeGuardRoots,
} from "./write-guard";
import tmpLeaks from "./tmp-leaks.cjs";

scrubSecretEnv();

tmpLeaks.armTmpLeaks();
tmpLeaks.setTestFile(
  path.relative(process.cwd(), expect.getState().testPath ?? "") || "unknown",
);
tmpLeaks.record(
  tmpLeaks.listFile(),
  path.join(os.tmpdir(), `den-test-${process.pid}`),
  "setup",
);

process.env.DEN_GATE_LOAD5 = "0";
process.env.DEN_GATE_FREE_MEM = "100";
process.env.DEN_GATE_SWAP_GB = "0";
process.env.DEN_GATE_VMS = "0";
process.env.DEN_CLI_LINK = "off";
process.env.DEN_OUTBOX_SOCKET_ROUTE = "off";

if (!process.env.DEN_EDGE_SOCKET)
  process.env.DEN_EDGE_SOCKET = path.join(
    os.tmpdir(),
    `den-test-${process.pid}`,
    "no-edge.sock",
  );

if (!process.env.DEN_HOME)
  process.env.DEN_HOME = path.join(
    os.tmpdir(),
    `den-test-${process.pid}`,
    ".den",
  );

if (!process.env.DEN_GATE_DIR)
  process.env.DEN_GATE_DIR = path.join(
    os.tmpdir(),
    `den-test-${process.pid}`,
    "gate-slots",
  );

if (!process.env.DEN_ASK_DIR)
  process.env.DEN_ASK_DIR = path.join(
    os.tmpdir(),
    `den-test-${process.pid}`,
    "asks",
  );

if (!process.env.DEN_INSTALLS_DIR)
  process.env.DEN_INSTALLS_DIR = path.join(
    os.tmpdir(),
    `den-test-${process.pid}`,
    "installs",
  );

process.env.DEN_LOGIN_SHELL ??= "off";
process.env.DEN_QUARANTINE_CHECK ??= "off";

process.env.DEN_NO_OPEN = "1";

const guardRoots = writeGuardRoots();
armWriteGuard(afterAll, guardRoots);
const entry = linkedModulesEntry(guardRoots.checkout);
if (entry) process.argv[1] = entry;

armTripwire();
const checkoutRoot = process.cwd();
const configLocalBefore = configLocalSnapshot(checkoutRoot);
afterAll(() => {
  const calls = tripwireCalls();
  const changes = configLocalChanges(checkoutRoot, configLocalBefore);
  if (calls.length || changes.length)
    throw new Error(
      [
        ...(calls.length
          ? [
              "This test file ran a program of the developer's machine that a test never runs (open, osascript, opctl…; stub it, or pass --no-open):",
              ...calls.map((c) => `  ${c}`),
            ]
          : []),
        ...(changes.length
          ? [
              "This test file wrote the checkout's config/local (use a temp DEN_ROOT):",
              ...changes.map((c) => `  ${c}`),
            ]
          : []),
      ].join("\n"),
    );
});
process.env.DEN_RUNTIME_DIRS ??= "";

const stubs = path.join(
  os.tmpdir(),
  `den-test-${process.pid}`,
  "no-vendor-cli",
);
if (!(process.env.PATH ?? "").split(path.delimiter).includes(stubs)) {
  fs.mkdirSync(stubs, { recursive: true });
  for (const bin of [
    "claude",
    "codex",
    "gemini",
    "grok",
    "agy",
    "gh",
    "launchctl",
  ])
    fs.writeFileSync(path.join(stubs, bin), "#!/bin/sh\nexit 127\n", {
      mode: 0o755,
    });
  process.env.PATH = [stubs, process.env.PATH ?? "/usr/bin:/bin"].join(
    path.delimiter,
  );
}

guardSpawns(childProcess);
const sentinelBefore = sentinelMark();
afterAll(() => {
  const calls = sentinelCalls(sentinelBefore);
  if (!calls.length) return;
  const file = expect.getState().testPath ?? "an unnamed test file";
  const dir = process.env.DEN_TEST_SENTINEL;
  if (dir)
    try {
      fs.appendFileSync(
        path.join(path.dirname(dir), "sentinel-files.log"),
        `${path.relative(process.cwd(), file)}: ${calls.join(" | ")}\n`,
      );
    } catch {
      /* empty */
    }
  throw new Error(
    [
      "This test file ran a program a test never runs (the real-CLI sentinel, tests/sentinel.ts): use a fake by full path, or a fake folder ahead of the sentinel:",
      ...calls.map((c) => `  ${c}`),
    ].join("\n"),
  );
});

process.env.NODE_ENV = "test";

jest.setTimeout(10000);

{
  const file = expect.getState().testPath ?? "";
  if (/\.browser\.test\.ts$/.test(file)) {
    const raw = (process.env.DEN_BROWSER_TEST_TIMEOUT_MS ?? "").trim();
    const ms = /^\d+$/.test(raw) && Number(raw) > 0 ? Number(raw) : 60_000;
    jest.setTimeout(ms);
  }
}

global.console = {
  ...console,
  log: process.env.CI ? jest.fn() : console.log,
  debug: jest.fn(),
  error: console.error,
  warn: console.warn,
};

export {};
