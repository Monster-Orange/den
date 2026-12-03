import chalk from "chalk";
import { product } from "../../shared/product.js";
import { getActiveWorkspace } from "../../projects/environment-manager/workspaces.js";
import {
  stacksOfRepo,
  switchRepoMode,
  type RepoModeResult,
} from "../../projects/repo-mode.js";

export async function restartStacksOf(repo: string): Promise<void> {
  const { loadStackContext } = await import("../../projects/stacks/status.js");
  const names = stacksOfRepo(loadStackContext().stacks, repo);
  if (names.length === 0) {
    console.log(
      chalk.yellow(
        `  ${repo} has no stack to bring up: restart its services with \`${product().cli} restart ${repo}\`\n`,
      ),
    );
    return;
  }
  const { cmdStack } = await import("../../projects/stack-command.js");
  try {
    await cmdStack(["restart", ...names]);
  } catch (e) {
    console.log(chalk.red(`\n  ${(e as Error).message}\n`));
    process.exitCode = 1;
  }
}

export function useRepoMode(
  repoName: string,
  mode: "dev-managed" | "managed",
  linkedPath: string | undefined,
  branch: string | undefined,
): void {
  const ws = getActiveWorkspace();
  if (!ws) {
    console.log(chalk.red("\n  No active project.\n"));
    process.exitCode = 1;
    return;
  }
  let r: RepoModeResult;
  try {
    r = switchRepoMode({
      workspace: ws.name,
      repo: repoName,
      mode,
      ...(branch !== undefined ? { branch } : {}),
      ...(linkedPath ? { path: linkedPath } : {}),
      addIfMissing: true,
    });
  } catch (e) {
    console.log(chalk.red(`\n  ${(e as Error).message}\n`));
    process.exitCode = 1;
    return;
  }
  const detail =
    r.mode === "dev-managed"
      ? `dev-managed → ${r.path}`
      : `managed (branch: ${r.branch})`;
  console.log(chalk.green(`\n  ✓ ${chalk.bold(repoName)} is now ${detail}`));
  console.log(
    chalk.gray(
      `    services: ${r.keys.join(", ")}${r.added ? "  (added to project)" : ""}`,
    ),
  );
  const revert =
    mode === "dev-managed"
      ? `${product().cli} use-managed ${repoName}`
      : `${product().cli} use-local ${repoName}`;
  console.log(chalk.gray(`    revert: ${revert}`));
  console.log(
    chalk.gray(
      `    running services keep their old source until restarted: \`${product().cli} ${mode === "managed" ? `use-managed ${repoName} --branch=${r.branch}` : `use-local ${repoName}`} --up\` does it\n`,
    ),
  );
}
