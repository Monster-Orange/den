
import { execSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import type { DeployedRef } from "./branch-resolver.js";
import { getDistRoot } from "../../shared/paths.js";
import { assertSafeCloneDestination } from "../../projects/environment-manager/clone-guard.js";

const CLONES_DIR = path.resolve(getDistRoot(), ".smoke-clones");
const DEPLOYED_SHA_FILE = ".deployed-sha";

export function cloneDirFor(repoName: string, environment: string): string {
  return path.join(CLONES_DIR, repoName, environment);
}

function run(cmd: string, cwd?: string): void {
  execSync(cmd, {
    cwd,
    stdio: "inherit",
    env: {
      ...process.env,
      GIT_CREDENTIAL_HELPER: "!gh auth git-credential",
    },
  });
}

function runCapture(cmd: string, cwd?: string): string {
  return execSync(cmd, {
    cwd,
    stdio: ["ignore", "pipe", "pipe"],
    encoding: "utf-8",
    env: {
      ...process.env,
      GIT_CREDENTIAL_HELPER: "!gh auth git-credential",
    },
  }).trim();
}

export function ensureRepoAtSha(
  repoName: string,
  environment: string,
  originUrl: string,
  ref: DeployedRef,
): string {
  const cloneDir = cloneDirFor(repoName, environment);
  const shaFile = path.join(cloneDir, DEPLOYED_SHA_FILE);

  if (fs.existsSync(shaFile)) {
    const cached = fs.readFileSync(shaFile, "utf-8").trim();
    if (cached === ref.sha) {
      console.log(
        `  ✓ ${repoName}@${environment}: already at ${ref.sha.slice(0, 8)} (${ref.ref})`,
      );
      return cloneDir;
    }
    console.log(
      `  ↻ ${repoName}@${environment}: updating ${cached.slice(0, 8)} → ${ref.sha.slice(0, 8)} (${ref.ref})`,
    );
  } else {
    console.log(
      `  ⬇ ${repoName}@${environment}: cloning at ${ref.sha.slice(0, 8)} (${ref.ref})`,
    );
  }

  if (!fs.existsSync(cloneDir)) {
    assertSafeCloneDestination(cloneDir, repoName);
    fs.mkdirSync(cloneDir, { recursive: true });
    try {
      run(
        `git clone --filter=blob:none --depth=1 --branch "${ref.ref}" ` +
          `-c credential.helper="!gh auth git-credential" ` +
          `"${originUrl}" "${cloneDir}"`,
      );
    } catch {
      fs.rmSync(cloneDir, { recursive: true, force: true });
      fs.mkdirSync(cloneDir, { recursive: true });
      run(
        `git clone --filter=blob:none --depth=1 ` +
          `-c credential.helper="!gh auth git-credential" ` +
          `"${originUrl}" "${cloneDir}"`,
      );
    }
  }

  const currentSha = runCapture("git rev-parse HEAD", cloneDir);
  if (currentSha !== ref.sha) {
    try {
      run(
        `git -c credential.helper="!gh auth git-credential" ` +
          `fetch --depth=1 origin "${ref.sha}"`,
        cloneDir,
      );
      run(`git checkout "${ref.sha}"`, cloneDir);
    } catch {
      run(
        `git -c credential.helper="!gh auth git-credential" ` +
          `fetch --depth=1 origin "${ref.ref}"`,
        cloneDir,
      );
      run(`git checkout "${ref.sha}"`, cloneDir);
    }
  }

  writeFileAtomic(shaFile, ref.sha);

  console.log(
    `  ✓ ${repoName}@${environment}: ready at ${ref.sha.slice(0, 8)}`,
  );
  return cloneDir;
}
