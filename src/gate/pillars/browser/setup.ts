
import * as fs from "fs";
import * as path from "path";
import {
  discoverRepos,
  findManifest,
  resolveRepoPath,
} from "../smoke/discover.js";
import type { Environment } from "../../../shared/types/index.js";
import { getDistRoot } from "../../../shared/paths.js";

import { product } from "../../../shared/product.js";
import { enginePath } from "../../../shared/engine.js";
const PROJECT_ROOT = getDistRoot();

const SYNTH_RUN_DIR = path.resolve(PROJECT_ROOT, ".synth-run");
const ENGINE_MODULES = path.resolve(PROJECT_ROOT, "node_modules");
const SYNTHETIC_FIXTURES = enginePath("src/gate/pillars/browser/fixtures");
interface SyntheticsManifest {
  testDir: string;
  testMatch: string;
  baseUrlKey: "api" | "web";
  auth: ("admin" | "user")[];
}

interface SyntheticsManifest {
  name?: string;
  synthetics?: SyntheticsManifest;
}

function findSyntheticsManifest(
  repoName: string,
): { repoPath: string; synthetics: SyntheticsManifest; name: string } | null {
  const discovered = findManifest(repoName);
  if (!discovered) return null;

  const manifest = discovered.manifest as SyntheticsManifest | null;
  if (!manifest?.synthetics) return null;
  return {
    repoPath: discovered.repoPath,
    synthetics: manifest.synthetics,
    name: manifest.name ?? repoName,
  };
}

const SPEC_RE = /\.spec\.ts$/;

const ASSET_RE =
  /\.(png|jpg|jpeg|gif|webp|pdf|glb|npy|zip|json|txt|csv|mp4|mp3|wav|svg)$/i;

function copyDir(src: string, dst: string): number {
  let count = 0;
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;

    if (entry.isDirectory()) {
      const subDst = path.join(dst, entry.name);
      fs.mkdirSync(subDst, { recursive: true });
      count += copyDir(path.join(src, entry.name), subDst);
    } else if (
      SPEC_RE.test(entry.name) ||
      entry.name === "manifest.yml" ||
      ASSET_RE.test(entry.name)
    ) {
      fs.copyFileSync(path.join(src, entry.name), path.join(dst, entry.name));
      count++;
    }
  }
  return count;
}

function autoDetectSyntheticsRepo(): {
  repoPath: string;
  synthetics: SyntheticsManifest;
  name: string;
} | null {
  for (const repo of discoverRepos()) {
    const manifest = repo.manifest as SyntheticsManifest | null;
    if (!manifest?.synthetics) continue;
    const testDir = path.resolve(repo.repoPath, manifest.synthetics.testDir);
    if (fs.existsSync(testDir)) {
      return {
        repoPath: repo.repoPath,
        synthetics: manifest.synthetics,
        name: manifest.name ?? repo.repoName,
      };
    }
  }
  return null;
}

async function main() {
  const explicitRepo = process.env.SYNTH_REPO;
  const environment = (process.env.E2E_ENVIRONMENT || "local") as Environment;

  const discovered = explicitRepo
    ? findSyntheticsManifest(explicitRepo)
    : autoDetectSyntheticsRepo();

  if (!discovered) {
    const hint = explicitRepo
      ? `repo "${explicitRepo}"`
      : "any discovered repo";
    console.error(`❌ No synthetics config found in ${hint}.`);
    console.error(
      `   Ensure the repo is in your active workspace or registered via make register-repos,`,
    );
    console.error(
      `   and that its ${product().manifestYml} contains a "synthetics" section with a valid testDir.`,
    );
    process.exit(1);
  }

  const repoName = discovered.name;

  let repoPath = discovered.repoPath;
  if (environment !== "local") {
    const repo = findManifest(repoName);
    if (repo) {
      try {
        repoPath = resolveRepoPath(repo, environment);
      } catch (err) {
        console.error(`❌ ${(err as Error).message}`);
        process.exit(1);
      }
    }
  }

  const { synthetics } = discovered;
  const testDir = path.resolve(repoPath, synthetics.testDir);

  if (!fs.existsSync(testDir)) {
    console.error(`❌ Synthetics testDir not found: ${testDir}`);
    process.exit(1);
  }

  const stagingDir = path.join(SYNTH_RUN_DIR, repoName);

  fs.rmSync(SYNTH_RUN_DIR, { recursive: true, force: true });
  fs.mkdirSync(stagingDir, { recursive: true });

  const nmDir = path.join(stagingDir, "node_modules");
  const pwScopeDir = path.join(nmDir, "@playwright");
  const denScopeDir = path.join(nmDir, `@${product().cli}`);
  fs.mkdirSync(pwScopeDir, { recursive: true });
  fs.mkdirSync(denScopeDir, { recursive: true });

  const pwTestSrc = path.join(ENGINE_MODULES, "@playwright", "test");
  const pwTestDst = path.join(pwScopeDir, "test");
  fs.symlinkSync(pwTestSrc, pwTestDst);

  const pwSrc = path.join(ENGINE_MODULES, "playwright");
  const pwDst = path.join(nmDir, "playwright");
  fs.symlinkSync(pwSrc, pwDst);

  const denTestDst = path.join(denScopeDir, "test");
  fs.symlinkSync(SYNTHETIC_FIXTURES, denTestDst);

  const count = copyDir(testDir, stagingDir);
  if (count === 0) {
    console.warn(`  ⚠  No .spec.ts or asset files found in ${testDir}`);
  }

  console.log(`✅ Staged ${count} file(s) → .synth-run/${repoName}/`);
  console.log(
    `   Shims: @playwright/test → ${product().cli}/node_modules, @${product().cli}/test → pillars/browser/fixtures/`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
