import { execSync, spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { DEN_WORKSPACES_DIR, DEN_SERVICES_DIR } from "./workspaces.js";
import { assertOwnWorkspaceDir } from "./workspaces-root.js";
import { getDistRoot } from "../../shared/paths.js";
import { readManifest } from "../manifest/read-manifest.js";
import { readUserConfig } from "../../shared/den-config.js";
import {
  spawnInteractive,
  spawnStreaming,
} from "../../shared/process/spawn-streaming.js";
import { buildServiceEnv, opCommandEnv } from "./service-env.js";
import { commandEnv } from "../../shared/process/login-env.js";
import { assertSafeCloneDestination } from "./clone-guard.js";
import {
  SAFE_SLUG_RE,
  isGitRemote,
  isSafeRemote,
  redactRemote,
} from "./git-remote.js";
import type { CommandDef } from "../../shared/types/index.js";

const KNOWN_TERMINALS: ReadonlyArray<{
  key: string;
  appName: string;
  appPaths: readonly string[];
}> = [
  {
    key: "terminal",
    appName: "Terminal",
    appPaths: ["/System/Applications/Utilities/Terminal.app"],
  },
  { key: "iterm2", appName: "iTerm", appPaths: ["/Applications/iTerm.app"] },
  {
    key: "ghostty",
    appName: "Ghostty",
    appPaths: [
      "/Applications/Ghostty.app",
      path.join(os.homedir(), "Applications/Ghostty.app"),
    ],
  },
  { key: "warp", appName: "Warp", appPaths: ["/Applications/Warp.app"] },
  {
    key: "kitty",
    appName: "kitty",
    appPaths: [
      "/Applications/kitty.app",
      path.join(os.homedir(), "Applications/kitty.app"),
    ],
  },
  {
    key: "alacritty",
    appName: "Alacritty",
    appPaths: [
      "/Applications/Alacritty.app",
      path.join(os.homedir(), "Applications/Alacritty.app"),
    ],
  },
  { key: "hyper", appName: "Hyper", appPaths: ["/Applications/Hyper.app"] },
];

function resolveTerminalAppName(key: string): string | null {
  const terminal = KNOWN_TERMINALS.find((t) => t.key === key);
  if (!terminal) return null;
  for (const p of terminal.appPaths) {
    if (fs.existsSync(p)) return terminal.appName;
  }
  return null;
}

const GH_CREDENTIAL = `-c credential.helper="!gh auth git-credential"`;

function git(cmd: string, cwd?: string, gh = true): void {
  execSync(`git ${gh ? `${GH_CREDENTIAL} ` : ""}${cmd}`, {
    cwd,
    stdio: "inherit",
  });
}

const PLAIN_MARK = "den.credential";

function usesGhCredential(repoPath: string): boolean {
  try {
    return (
      execSync(`git config --local --get ${PLAIN_MARK}`, {
        cwd: repoPath,
        stdio: ["ignore", "pipe", "ignore"],
        encoding: "utf-8",
      }).trim() !== "git"
    );
  } catch {
    return true;
  }
}

function gitClone(args: string, source: string, dest: string): void {
  const plain = isGitRemote(source);
  git(`clone ${args}"${cloneUrlOf(source)}" "${dest}"`, undefined, !plain);
  if (plain) git(`config --local ${PLAIN_MARK} git`, dest, false);
}

function gitCapture(cmd: string, cwd?: string): string {
  return execSync(cmd, {
    cwd,
    stdio: ["ignore", "pipe", "pipe"],
    encoding: "utf-8",
  }).trim();
}

export function ghCloneUrl(ghSlug: string): string {
  return `https://github.com/${ghSlug}.git`;
}

export function cloneUrlOf(source: string): string {
  return isGitRemote(source) ? source : ghCloneUrl(source);
}

function shown(source: string): string {
  return isGitRemote(source) ? redactRemote(source) : source;
}

export const SAFE_BRANCH_RE = /^[a-zA-Z0-9._/-]+$/;
export { SAFE_SLUG_RE };

function assertSafeBranch(branch: string): void {
  if (!SAFE_BRANCH_RE.test(branch)) {
    throw new Error(
      `Invalid branch name "${branch}" — only letters, digits, ".", "_", "/" and "-" are allowed`,
    );
  }
}

function assertSafeSlug(ghSlug: string): void {
  if (isGitRemote(ghSlug) && isSafeRemote(ghSlug)) return;
  if (!SAFE_SLUG_RE.test(ghSlug)) {
    throw new Error(
      `Invalid GitHub slug "${redactRemote(ghSlug)}" — expected "owner/repo" using only letters, digits, ".", "_" and "-"`,
    );
  }
}

function resolveSetupCommand(repoPath: string): string | null {
  const manifest = readManifest(repoPath);
  if (manifest?.services) {
    const entryKey = manifest.entrypoint;
    const serviceKeys = entryKey
      ? [
          entryKey,
          ...Object.keys(manifest.services).filter((k) => k !== entryKey),
        ]
      : Object.keys(manifest.services);
    for (const key of serviceKeys) {
      const def: CommandDef | undefined =
        manifest.services[key]?.commands?.local?.["setup"];
      if (def) return typeof def === "string" ? def : def.cmd;
    }
  }
  if (fs.existsSync(path.join(repoPath, "Makefile"))) return "make setup";
  return null;
}

export const NON_INTERACTIVE_SETUP_ENV: NodeJS.ProcessEnv = {
  CI: "1",
  HUSKY: "0",
  GIT_TERMINAL_PROMPT: "0",
  GIT_CONFIG_COUNT: "1",
  GIT_CONFIG_KEY_0: "credential.helper",
  GIT_CONFIG_VALUE_0: "!gh auth git-credential",
};

export interface HiddenSetupResult {
  code: number;
  stalledPrompt?: string;
}

const INTERACTIVE_PROMPT_RE =
  /(\[\s*[yY](es)?\s*\/\s*[nN]o?\s*\]|\[\s*[nN]o?\s*\/\s*[yY](es)?\s*\]|\(\s*[yY](es)?\s*\/\s*[nN]o?\s*\)|password\s*:?\s*$|\?\s*$)/;

const PROMPT_STALL_MS = 15_000;

export function runSetupHidden(
  repoPath: string,
  onLine: (line: string) => void,
): Promise<HiddenSetupResult> {
  const setupCmd = resolveSetupCommand(repoPath);
  if (!setupCmd) return Promise.resolve({ code: 0 });
  return new Promise<HiddenSetupResult>((resolve) => {
    let stallTimer: ReturnType<typeof setTimeout> | null = null;
    let stalledPrompt: string | undefined;

    const killGroup = (): void => {
      try {
        if (proc.pid) process.kill(-proc.pid, "SIGTERM");
      } catch {
        /* empty */
      }
    };
    const onSigint = (): void => {
      killGroup();
      process.exit(130);
    };

    const clearStall = (): void => {
      if (stallTimer) {
        clearTimeout(stallTimer);
        stallTimer = null;
      }
    };

    const guardedCmd = `yes n 2>/dev/null | ( ${setupCmd} )`;
    const proc = spawnStreaming(
      guardedCmd,
      [],
      opCommandEnv(
        commandEnv(),
        buildServiceEnv(commandEnv()),
        NON_INTERACTIVE_SETUP_ENV,
      ),
      (line) => {
        clearStall();
        if (INTERACTIVE_PROMPT_RE.test(line.trim())) {
          const prompt = line.trim();
          stallTimer = setTimeout(() => {
            stalledPrompt = prompt;
            killGroup();
          }, PROMPT_STALL_MS);
        }
        onLine(line);
      },
      (code) => {
        clearStall();
        process.removeListener("SIGINT", onSigint);
        resolve({
          code: stalledPrompt && code === 0 ? 1 : code,
          stalledPrompt,
        });
      },
      repoPath,
      true,
    );
    process.once("SIGINT", onSigint);
  });
}

export function runSetupInteractive(repoPath: string): Promise<number> {
  const setupCmd = resolveSetupCommand(repoPath);
  if (!setupCmd) return Promise.resolve(0);
  return new Promise<number>((resolve) => {
    spawnInteractive(
      setupCmd,
      opCommandEnv(commandEnv(), buildServiceEnv(commandEnv())),
      resolve,
      repoPath,
    );
  });
}

export function setupMarkerPath(repoPath: string): string {
  return path.join(
    path.dirname(repoPath),
    `.${path.basename(repoPath)}.setup-ok`,
  );
}

export function hasSetupSucceeded(repoPath: string): boolean {
  return fs.existsSync(setupMarkerPath(repoPath));
}

export function markSetupSucceeded(repoPath: string): void {
  try {
    fs.writeFileSync(
      setupMarkerPath(repoPath),
      `${new Date().toISOString()}\n`,
    );
  } catch {
    /* empty */
  }
}

export function hasSetupCommand(repoPath: string): boolean {
  return resolveSetupCommand(repoPath) !== null;
}

function runSetupIfDefined(repoPath: string): void {
  try {
    const setupCmd = resolveSetupCommand(repoPath);
    if (!setupCmd) return;

    const repoName = path.basename(repoPath);
    console.log(`  ⚙ Opening terminal for setup in ${repoName}: ${setupCmd}`);

    const safePath = repoPath.replace(/'/g, "'\\''");
    const tmp = path.join(
      os.tmpdir(),
      `${product().cli}-setup-${repoName}-${Date.now()}.command`,
    );
    const exportLines = Object.entries(buildServiceEnv()).map(
      ([k, v]) => `export ${k}='${String(v).replace(/'/g, "'\\''")}'`,
    );
    fs.writeFileSync(
      tmp,
      [
        "#!/bin/bash",
        `echo "${product().title} — running setup for ${repoName}"`,
        `echo "  ${setupCmd}"`,
        `echo ""`,
        ...exportLines,
        `cd '${safePath}'`,
        setupCmd,
        `EXIT_CODE=$?`,
        `echo ""`,
        `if [ $EXIT_CODE -eq 0 ]; then echo "✓ Setup complete."; else echo "✗ Setup failed (exit $EXIT_CODE)."; fi`,
        `echo "Press enter to close this window."`,
        `read`,
        "",
      ].join("\n"),
      { mode: 0o755 },
    );

    const userTerminal = readUserConfig().terminal;
    const appName = userTerminal ? resolveTerminalAppName(userTerminal) : null;
    const openArgs = appName ? ["-a", appName, tmp] : [tmp];
    spawnSync("open", openArgs, { timeout: 5_000 });

    const cleanupTimer = setTimeout(() => {
      try {
        fs.unlinkSync(tmp);
      } catch {
        /* empty */
      }
    }, 5_000);
    cleanupTimer.unref();
  } catch (err) {
    console.warn(
      `  ⚠ Setup failed for ${path.basename(repoPath)}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

export function ensureManagedServiceClone(
  repoName: string,
  ghSlug: string,
  branch = "main",
  runSetup = true,
): string {
  assertSafeSlug(ghSlug);
  assertSafeBranch(branch);
  const cloneDir = path.join(DEN_SERVICES_DIR, repoName, branch);

  if (!fs.existsSync(cloneDir)) {
    assertSafeCloneDestination(cloneDir, repoName);
    console.log(
      `  ⬇ Cloning ${shown(ghSlug)}@${branch} → ${product().servicesDir}/${repoName}/${branch}/`,
    );
    fs.mkdirSync(path.join(DEN_SERVICES_DIR, repoName), {
      recursive: true,
    });
    gitClone(`--filter=blob:none --branch "${branch}" `, ghSlug, cloneDir);
    if (runSetup) runSetupIfDefined(cloneDir);
  } else {
    git("pull --ff-only", cloneDir, usesGhCredential(cloneDir));
  }

  return cloneDir;
}

export function ensureManagedServiceCloneNewBranch(
  repoName: string,
  ghSlug: string,
  baseBranch: string,
  newBranch: string,
): string {
  assertSafeSlug(ghSlug);
  assertSafeBranch(baseBranch);
  assertSafeBranch(newBranch);
  const cloneDir = path.join(DEN_SERVICES_DIR, repoName, newBranch);
  if (!fs.existsSync(cloneDir)) {
    assertSafeCloneDestination(cloneDir, repoName);
    console.log(
      `  ⬇ Cloning ${shown(ghSlug)}@${baseBranch} → ${product().servicesDir}/${repoName}/${newBranch}/ (new branch: ${newBranch})`,
    );
    fs.mkdirSync(path.dirname(cloneDir), { recursive: true });
    gitClone(`--filter=blob:none --branch "${baseBranch}" `, ghSlug, cloneDir);
    git(`checkout -b "${newBranch}"`, cloneDir);
    runSetupIfDefined(cloneDir);
  }
  return cloneDir;
}

export function ensureDevManagedClone(
  targetDir: string,
  ghSlug: string,
  branch: string,
): string {
  assertSafeSlug(ghSlug);
  assertSafeBranch(branch);
  if (!fs.existsSync(targetDir)) {
    const leafName = path.basename(targetDir);
    assertSafeCloneDestination(targetDir, leafName);
    console.log(`  ⬇ Cloning ${shown(ghSlug)}@${branch} → ${targetDir}/`);
    fs.mkdirSync(path.dirname(targetDir), { recursive: true });
    try {
      gitClone(`--filter=blob:none --branch "${branch}" `, ghSlug, targetDir);
    } catch {
      gitClone(`--filter=blob:none `, ghSlug, targetDir);
      try {
        git(`checkout "${branch}"`, targetDir);
      } catch {
        git(`checkout -b "${branch}"`, targetDir);
        console.log(`  ✓ Created new branch ${branch} in ${leafName}`);
      }
    }
    runSetupIfDefined(targetDir);
  }
  return targetDir;
}

export function ensureWorkspaceClone(
  workspaceName: string,
  repoName: string,
  ghSlug: string,
  branch: string,
): string {
  assertSafeSlug(ghSlug);
  assertSafeBranch(branch);
  const wsDir = path.join(DEN_WORKSPACES_DIR, workspaceName);
  const cloneDir = path.join(wsDir, repoName);

  if (!fs.existsSync(cloneDir)) {
    assertSafeCloneDestination(cloneDir, repoName);
    console.log(
      `  ⬇ Cloning ${shown(ghSlug)}@${branch} → ${product().workspacesDir}/${workspaceName}/${repoName}/`,
    );
    fs.mkdirSync(wsDir, { recursive: true });

    try {
      gitClone(`--filter=blob:none --branch "${branch}" `, ghSlug, cloneDir);
    } catch {
      gitClone(`--filter=blob:none `, ghSlug, cloneDir);
      git(`checkout -b "${branch}"`, cloneDir);
      console.log(`  ✓ Created new branch ${branch} in ${repoName}`);
    }
    runSetupIfDefined(cloneDir);
  }

  return cloneDir;
}

export function deleteWorkspaceDirectory(workspaceName: string): void {
  const wsDir = path.join(DEN_WORKSPACES_DIR, workspaceName);
  if (!fs.existsSync(wsDir)) return;

  for (const entry of fs.readdirSync(wsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const repoDir = path.join(wsDir, entry.name);
    try {
      const unpushed = gitCapture(
        "git log --oneline @{u}..HEAD 2>/dev/null | wc -l",
        repoDir,
      );
      if (parseInt(unpushed, 10) > 0) {
        console.warn(
          `  ⚠ ${entry.name} has unpushed commits — push before deleting`,
        );
      }
    } catch {
      /* empty */
    }
  }

  assertOwnWorkspaceDir(wsDir, getDistRoot());
  fs.rmSync(wsDir, { recursive: true, force: true });
}

export function renameWorkspaceDirectory(
  oldDir: string,
  newName: string,
): string | null {
  if (!fs.existsSync(oldDir)) return null;

  const oldName = path.basename(oldDir);
  const newDir = path.join(DEN_WORKSPACES_DIR, newName);

  if (fs.existsSync(newDir)) {
    const backupDir = path.join(
      DEN_WORKSPACES_DIR,
      `${newName}-backup-${Date.now()}`,
    );
    fs.renameSync(newDir, backupDir);
  }

  fs.mkdirSync(DEN_WORKSPACES_DIR, { recursive: true });
  fs.renameSync(oldDir, newDir);

  const oldCodeWs = path.join(newDir, `${oldName}.code-workspace`);
  const newCodeWs = path.join(newDir, `${newName}.code-workspace`);
  if (fs.existsSync(oldCodeWs)) {
    fs.renameSync(oldCodeWs, newCodeWs);
  }

  return newDir;
}

export function checkBehindCount(repoPath: string): number {
  try {
    gitCapture("git fetch --quiet", repoPath);
    const behind = gitCapture("git rev-list --count HEAD..@{u}", repoPath);
    return parseInt(behind, 10);
  } catch {
    return -1;
  }
}

export function pullRepo(repoPath: string): void {
  try {
    git("restore .", repoPath);
  } catch {
    /* empty */
  }
  git("pull --ff-only", repoPath, usesGhCredential(repoPath));
}

export function fetchAndFastForward(repoPath: string): {
  behind: number;
  pulled: boolean;
  error?: string;
} {
  const GH_CRED = usesGhCredential(repoPath) ? GH_CREDENTIAL : "";
  try {
    execSync(`git ${GH_CRED} fetch --quiet`, {
      cwd: repoPath,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (e) {
    return { behind: -1, pulled: false, error: (e as Error).message };
  }
  let behind: number;
  try {
    behind = parseInt(
      gitCapture("git rev-list --count HEAD..@{u}", repoPath),
      10,
    );
  } catch {
    return { behind: -1, pulled: false };
  }
  if (Number.isNaN(behind)) return { behind: -1, pulled: false };
  if (behind === 0) return { behind: 0, pulled: false };
  try {
    execSync("git restore .", {
      cwd: repoPath,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch {
    /* empty */
  }
  try {
    execSync(`git ${GH_CRED} merge --ff-only @{u}`, {
      cwd: repoPath,
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { behind, pulled: true };
  } catch (e) {
    return { behind, pulled: false, error: (e as Error).message };
  }
}

import { spawn } from "child_process";

import { product } from "../../shared/product.js";
function runGitAsync(
  args: string[],
  cwd: string | undefined,
  isCancelled: (() => boolean) | undefined,
): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve, reject) => {
    const proc = spawn("git", args, {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    proc.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    proc.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    const cancelTimer = isCancelled
      ? setInterval(() => {
          if (isCancelled()) {
            if (cancelTimer) clearInterval(cancelTimer);
            try {
              proc.kill();
            } catch {
              /* empty */
            }
          }
        }, 500)
      : null;
    proc.on("close", (code) => {
      if (cancelTimer) clearInterval(cancelTimer);
      resolve({ stdout, stderr, code: code ?? -1 });
    });
    proc.on("error", (err) => {
      if (cancelTimer) clearInterval(cancelTimer);
      reject(err);
    });
  });
}

export interface SyncResult {
  behind: number;
  pulled: boolean;
  error?: string;
  cancelled?: boolean;
}

export async function checkManagedCloneBehind(
  repoPath: string,
  isCancelled?: () => boolean,
): Promise<{ behind: number; cancelled?: boolean }> {
  try {
    const { code } = await runGitAsync(
      ["fetch", "--quiet"],
      repoPath,
      isCancelled,
    );
    if (isCancelled?.()) {
      return { behind: 0, cancelled: true };
    }
    if (code !== 0) return { behind: -1 };
  } catch {
    return { behind: -1 };
  }

  try {
    const { stdout, code } = await runGitAsync(
      ["rev-list", "--count", "HEAD..@{u}"],
      repoPath,
      isCancelled,
    );
    if (isCancelled?.()) {
      return { behind: 0, cancelled: true };
    }
    if (code !== 0) return { behind: -1 };
    const behind = parseInt(stdout.trim(), 10);
    if (Number.isNaN(behind)) return { behind: -1 };
    return { behind };
  } catch {
    return { behind: -1 };
  }
}

export async function pullManagedClone(
  repoPath: string,
  behind: number,
  isCancelled?: () => boolean,
): Promise<SyncResult> {
  try {
    await runGitAsync(["restore", "."], repoPath, isCancelled);
    if (isCancelled?.()) {
      return { behind, pulled: false, cancelled: true };
    }
  } catch {
    /* empty */
  }

  try {
    const { code, stderr } = await runGitAsync(
      ["pull", "--ff-only"],
      repoPath,
      isCancelled,
    );
    if (isCancelled?.()) {
      return { behind, pulled: false, cancelled: true };
    }
    if (code !== 0) {
      const detail = stderr.trim();
      return {
        behind,
        pulled: false,
        error: detail ? `pull failed: ${detail}` : `pull exited ${code}`,
      };
    }
    return { behind, pulled: true };
  } catch (e) {
    return { behind, pulled: false, error: (e as Error).message };
  }
}

export async function syncManagedClone(
  repoPath: string,
  isCancelled?: () => boolean,
): Promise<SyncResult> {
  const chk = await checkManagedCloneBehind(repoPath, isCancelled);
  if (chk.cancelled) {
    return { behind: chk.behind, pulled: false, cancelled: true };
  }
  if (chk.behind <= 0) return { behind: chk.behind, pulled: false };
  return pullManagedClone(repoPath, chk.behind, isCancelled);
}
