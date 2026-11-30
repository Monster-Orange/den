
import * as fs from "fs";
import * as path from "path";
import { findManifest, resolveRepoPath, resolveService } from "./discover.js";
import { stageSmokeTree } from "./staging.js";
import type { Environment } from "../../../shared/types/index.js";
import { getDistRoot } from "../../../shared/paths.js";
import { smokeRepoName } from "./smoke-repo.js";

import { product } from "../../../shared/product.js";
const PROJECT_ROOT = getDistRoot();
const SMOKE_RUN_DIR = path.resolve(PROJECT_ROOT, ".smoke-run");
const ENGINE_MODULES = path.resolve(PROJECT_ROOT, "node_modules");

async function main() {
  const serviceName = process.env.SMOKE_SERVICE || "api";
  const repoName = smokeRepoName();
  const environment = (process.env.E2E_ENVIRONMENT || "local") as Environment;
  const useLocalCheckout = process.env.USE_LOCAL_CHECKOUT === "1";

  const discovered = findManifest(repoName);
  if (!discovered) {
    console.error(
      `❌ No manifest found for repo "${repoName}" in .${product().name}/`,
    );
    console.error(`   Run: make smoke-link repo=${repoName}`);
    process.exit(1);
  }

  let repoPath: string;
  try {
    repoPath = resolveRepoPath(discovered, environment, useLocalCheckout);
  } catch (err) {
    console.error(`❌ ${(err as Error).message}`);
    process.exit(1);
  }

  const envDiscovered = { ...discovered, repoPath };
  const svc = resolveService(envDiscovered, serviceName);
  if (!svc) {
    const available = Object.keys(discovered.manifest.smoke ?? {}).join(", ");
    console.error(
      `❌ Service "${serviceName}" not found in ${repoName}/${product().manifestJson}`,
    );
    console.error(`   Available: ${available}`);
    process.exit(1);
  }

  const stagingDir = path.join(SMOKE_RUN_DIR, `${repoName}-${serviceName}`);

  fs.rmSync(stagingDir, { recursive: true, force: true });
  fs.mkdirSync(stagingDir, { recursive: true });

  const nmDir = path.join(stagingDir, "node_modules");
  const pwScopeDir = path.join(nmDir, "@playwright");
  fs.mkdirSync(pwScopeDir, { recursive: true });

  const pwTestSrc = path.join(ENGINE_MODULES, "@playwright", "test");
  const pwTestDst = path.join(pwScopeDir, "test");
  fs.symlinkSync(pwTestSrc, pwTestDst);

  const pwSrc = path.join(ENGINE_MODULES, "playwright");
  const pwDst = path.join(nmDir, "playwright");
  fs.symlinkSync(pwSrc, pwDst);

  const result = stageSmokeTree(svc.testDir, stagingDir, svc.testMatch);
  if (result.matchedTestFiles === 0) {
    console.warn(
      `  ⚠  No files matching "${svc.testMatch}" found in ${svc.testDir}`,
    );
  }

  console.log(
    `✅ Staged ${result.matchedTestFiles} smoke test file(s) and ${result.copiedFiles} total file(s) → .smoke-run/${repoName}-${serviceName}/`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
