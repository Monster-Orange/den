#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { browserTests, jestLists } from "./affected-tests.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const ENGINES = ["chromium", "webkit"];

async function missingOf(launch) {
  const missing = [];
  for (const engine of ENGINES) {
    try {
      await launch(engine);
    } catch (e) {
      console.log(`${engine}: ${e.message.split("\n")[0]}`);
      missing.push(engine);
    }
  }
  return missing;
}

export async function ensureBrowsers({ files, launch, install }) {
  if (!files.length) return { code: "no_browser_tests", missing: [] };
  let missing = await missingOf(launch);
  if (missing.length && install) {
    install();
    missing = await missingOf(launch);
  }
  return {
    code: missing.length ? "browser_missing" : "browsers_ready",
    missing,
  };
}

function quarantinedBrowserFiles(shard) {
  const listed = execFileSync(
    path.join(ROOT, "node_modules", ".bin", "jest"),
    ["--listTests", shard],
    {
      cwd: ROOT,
      encoding: "utf-8",
      env: { ...process.env, DEN_TEST_QUARANTINE: "only" },
    },
  )
    .split("\n")
    .filter(Boolean)
    .map((f) => path.relative(ROOT, f).split(path.sep).join("/"));
  const { sources } = jestLists([]);
  return browserTests(sources, listed);
}

async function launch(engine) {
  const playwright = await import("playwright");
  await (await playwright[engine].launch()).close();
}

function install() {
  execFileSync("bash", ["scripts/ci-pw-install.sh", ...ENGINES], {
    cwd: ROOT,
    stdio: "inherit",
  });
}

async function main(args) {
  const shard = args.find((a) => /^--shard=\d+\/\d+$/.test(a));
  if (!shard) {
    console.error("usage: quarantine-browsers.mjs --shard=i/n [--no-install]");
    return 2;
  }
  const files = quarantinedBrowserFiles(shard);
  const { code, missing } = await ensureBrowsers({
    files,
    launch,
    install: args.includes("--no-install") ? null : install,
  });
  console.log(
    `quarantine-browsers: ${code} ${missing.join(" ")} (${files.length} quarantined browser test files on this shard)`,
  );
  return code === "browser_missing" ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exit(await main(process.argv.slice(2)));
