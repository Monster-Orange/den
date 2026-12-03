#!/usr/bin/env node
import { execFileSync, spawn, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const list = JSON.parse(
  fs.readFileSync(join(root, "scripts", "pr-checks.json"), "utf-8"),
);

const argv = process.argv.slice(2);
const flag = (f) => argv.includes(f);
const opt = (f) => {
  const i = argv.indexOf(f);
  return i >= 0 ? argv[i + 1] : undefined;
};

const quick = flag("--quick");
const checks = list.checks.filter(
  (c) => (!quick || c.quick) && !(flag("--no-tests") && c.builtin === "tests"),
);

if (flag("--list")) {
  for (const c of checks) console.log(c.name);
  process.exit(0);
}

const git = (...a) =>
  execFileSync("git", a, { cwd: root, encoding: "utf-8" }).trim();

const baseRef = opt("--base") ?? process.env.DEN_PR_BASE ?? "origin/next/queue";
let tip;
let base;
try {
  tip = git("rev-parse", "--verify", `${baseRef}^{commit}`);
  base = git("merge-base", "HEAD", tip);
} catch {
  console.error(
    `pr-checks: can't find ${baseRef}. Run git fetch origin, or pass --base <ref>.`,
  );
  process.exit(2);
}

const tmp = fs.realpathSync(
  fs.mkdtempSync(join(os.tmpdir(), "den-pr-checks-")),
);
const hasAt = (ref, file) =>
  spawnSync("git", ["cat-file", "-e", `${ref}:${file}`], { cwd: root })
    .status === 0;
const fromTip = (dir) => {
  const out = join(tmp, "base");
  fs.mkdirSync(out, { recursive: true });
  execFileSync(
    "sh",
    ["-c", `git archive "${tip}" ${dir} | tar -x -C "${out}"`],
    {
      cwd: root,
    },
  );
  return join(out, dir);
};

const gateCli = () => {
  const cli = process.env.DEN_GATE_CLI ?? "den";
  const ok = spawnSync(cli, ["--version"], { stdio: "ignore" }).status === 0;
  return ok ? cli : null;
};

const secs = (t) => ((Date.now() - t) / 1000).toFixed(1);

function run(cmd, args, env = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      cwd: root,
      stdio: ["ignore", "inherit", "inherit"],
      env: { ...process.env, ...env },
    });
    child.on("error", (e) => {
      console.error(`pr-checks: ${cmd}: ${e.message}`);
      resolve(false);
    });
    child.on("close", (code) => resolve(code === 0));
  });
}

const node = (args, env) => run(process.execPath, args, env);

async function gated(kind, label, args, env = {}, extra = []) {
  const cli = gateCli();
  if (!cli) {
    console.error(
      "pr-checks: no gate command. Put den on PATH, or set DEN_GATE_CLI to it.",
    );
    return false;
  }
  return run(
    cli,
    [
      "gate",
      "run",
      "--kind",
      kind,
      ...extra,
      "--label",
      `pr-checks ${label}`,
      "--",
      ...args,
    ],
    env,
  );
}

const builtins = {
  async guardrail() {
    const dir = hasAt(tip, "scripts/guardrail-lint/mo-gates.mjs")
      ? fromTip("scripts/guardrail-lint")
      : join(root, "scripts", "guardrail-lint");
    return node([join(dir, "mo-gates.mjs"), "--base", base, "--root", "."]);
  },
  async structure() {
    if (!hasAt(tip, ".arch-baseline.json"))
      return node([
        join(root, "scripts/arch-ratchet/arch-ratchet.mjs"),
        "--check",
      ]);
    const dir = fromTip("scripts/arch-ratchet");
    return node([join(dir, "arch-ratchet.mjs"), "--check", "--base", base]);
  },
  async tests() {
    const out = join(tmp, "affected.txt");
    if (
      !(await node(["scripts/affected-tests.mjs", base, "HEAD", "--out", out]))
    )
      return false;
    let files = fs.readFileSync(out, "utf-8").split("\n").filter(Boolean);
    const all =
      files[0] === "ALL" ||
      execFileSync(
        process.execPath,
        ["scripts/ci-force-all.mjs", "pull_request", base],
        { cwd: root, encoding: "utf-8" },
      ).trim() === "yes";
    if (all) files = [];
    if (!all && !files.length) {
      console.log("pr-checks: this change affects no tests");
      return true;
    }
    const jest = [
      "npx",
      "jest",
      "--forceExit",
      "--maxWorkers=1",
      "--passWithNoTests",
    ];
    const env = { DEN_TEST_QUARANTINE: "exclude" };
    const browser = files.filter((f) => f.endsWith(".browser.test.ts"));
    const cpu = files.filter((f) => !f.endsWith(".browser.test.ts"));
    let ok = true;
    for (const docker of ["skip", "only"]) {
      const e = { ...env, DEN_TEST_DOCKER: docker };
      if (all) {
        ok =
          (await gated("browser", `all ${docker}`, jest, e, ["--all-tests"])) &&
          ok;
        continue;
      }
      if (cpu.length)
        ok = (await gated("cpu", `cpu ${docker}`, [...jest, ...cpu], e)) && ok;
      if (browser.length)
        ok =
          (await gated(
            "browser",
            `browser ${docker}`,
            [...jest, ...browser],
            e,
          )) && ok;
    }
    return ok;
  },
};

const failed = [];
const t0 = Date.now();
console.log(
  `pr-checks: ${checks.length} checks against ${baseRef} (merge base ${base.slice(0, 9)})`,
);
for (const c of checks) {
  const t = Date.now();
  let ok;
  if (c.builtin) ok = await builtins[c.builtin]();
  else {
    const args = c.run.map((a) => a.replaceAll("{base}", base));
    if (c.gate) ok = await gated(c.gate, c.name, args);
    else if (args[0] === "node") ok = await node(args.slice(1));
    else ok = await run(args[0], args.slice(1));
  }
  console.log(`pr-checks: ${ok ? "ok" : "FAILED"} ${c.name} (${secs(t)} s)`);
  if (!ok) failed.push(c.name);
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`pr-checks: ${secs(t0)} s in all`);
if (failed.length) {
  console.error(`pr-checks: failed: ${failed.join(", ")}`);
  process.exit(1);
}
