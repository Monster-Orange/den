
import chalk from "chalk";
import inquirer from "inquirer";

import { product } from "../../shared/product.js";
export const STALLED_SETUP_CONFIRM_TIMEOUT_MS = 60_000;

export async function confirmWithTimeout(
  message: string,
  timeoutMs: number,
  defaultValue: boolean = true,
  timeoutValue: boolean = false,
): Promise<boolean> {
  const prompt = inquirer.prompt<{ confirmed: boolean }>([
    {
      type: "confirm",
      name: "confirmed",
      message,
      default: defaultValue,
    },
  ]);
  const answered = prompt.then(
    (a) => a,
    () => null,
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  try {
    const result = await Promise.race([answered, timedOut]);
    if (result === null) {
      try {
        (prompt.ui as unknown as { close(): void }).close();
      } catch {
        /* empty */
      }
      return timeoutValue;
    }
    return result.confirmed;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface StalledSetupDeps {
  isInteractive: () => boolean;
  confirm: (message: string) => Promise<boolean>;
  runSetupInteractive: (repoPath: string) => Promise<number>;
  markSetupSucceeded: (repoPath: string) => void;
  log: (line: string) => void;
}

export async function recoverStalledSetup(
  repoName: string,
  repoPath: string,
  stalledPrompt: string,
  deps: StalledSetupDeps,
): Promise<boolean> {
  deps.log(
    chalk.yellow(`\n  It stopped at a prompt ${product().cli} can't answer:`),
  );
  deps.log(chalk.gray(`  │ ${stalledPrompt}`));

  if (
    deps.isInteractive() &&
    (await deps.confirm(`Run setup for ${repoName} interactively now?`))
  ) {
    deps.log(chalk.cyan(`\n  ── setup ${repoName} (interactive) ──`));
    const code = await deps.runSetupInteractive(repoPath);
    if (code === 0) {
      deps.markSetupSucceeded(repoPath);
      deps.log(chalk.green(`\n  ✓ setup ${chalk.bold(repoName)}\n`));
      return true;
    }
    deps.log(chalk.red(`\n  ✗ setup ${repoName} failed (exit ${code})`));
    deps.log(
      chalk.yellow(
        `  Fix setup in ${repoPath}, then re-run \`${product().cli} up\` ` +
          `(or \`${product().cli} setup ${repoName}\`).\n`,
      ),
    );
    return false;
  }

  deps.log(
    chalk.yellow(
      `  Run it yourself once — \`cd ${repoPath} && make setup\` ` +
        `(or \`${product().cli} setup ${repoName}\`) — then re-run \`${product().cli} up\`.\n`,
    ),
  );
  return false;
}
