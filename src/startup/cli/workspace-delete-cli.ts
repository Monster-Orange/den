import chalk from "chalk";
import { cliPrompts } from "../../shared/cli/prompts.js";
import {
  deleteAnswerMs,
  stacksRefusal,
} from "../../projects/stacks/project-stop.js";
import { product } from "../../shared/product.js";
import { personServerFor } from "../../sign-in/person-server-cli.js";
import { retireChoicesAfter } from "../../projects/stacks/retire-choices.js";
import { deleteWorkspaceConfig } from "../../projects/environment-manager/workspaces.js";
import { deleteWorkspaceDirectory } from "../../projects/environment-manager/workspace-manager.js";
import {
  UnpushedWorkError,
  describeWork,
  type RepoWork,
} from "../../projects/unpushed-work.js";
import {
  workspaceViaServer,
  type DeleteChoice,
} from "../../projects/workspace-person.js";

function printUnpushed(unpushed: Record<string, unknown[]> | undefined): void {
  const rows = Object.values(unpushed ?? {}).flat() as RepoWork[];
  if (!rows.length) return;
  console.log(chalk.red("  Work that exists only on this computer:"));
  for (const w of rows)
    console.log(chalk.red(`    ${w.repo}: ${describeWork(w)}`));
  console.log(
    chalk.gray(
      `  Add --delete-unpushed to delete this work too, or leave out --delete-files to keep the files.\n`,
    ),
  );
}

export const nothingChanged = (code?: string): boolean =>
  code !== "folder_not_deleted" && code !== "stacks_running";

async function throughServer(
  name: string,
  choice: DeleteChoice,
): Promise<boolean> {
  const server = personServerFor(undefined, { answerMs: deleteAnswerMs(name) });
  const a = await workspaceViaServer("delete", name, server, choice);
  if (a.kind === "unanswered") return false;
  if (a.kind === "refused") {
    console.log(
      chalk.red(
        `\n  ${a.error}${nothingChanged(a.code) ? "; nothing was changed." : ""}`,
      ),
    );
    if (a.code === "unpushed_work") printUnpushed(a.unpushed);
    else console.log("");
    process.exitCode = 1;
  } else console.log(chalk.green(`\n  ✓ Deleted project: ${name}\n`));
  return true;
}

export async function deleteProjectCli(
  name: string,
  args: string[],
): Promise<void> {
  const yes = args.includes("--yes") || args.includes("-y");
  const choice: DeleteChoice = {
    deleteFiles: args.includes("--delete-files"),
    deleteUnpushed: args.includes("--delete-unpushed"),
  };
  if (!yes && !process.stdin.isTTY) {
    console.log(
      chalk.red(
        `\n  Deleting a project asks first, and there is no terminal to ask in. Add --yes: ${product().cli} workspace delete ${JSON.stringify(args[1])} --yes\n`,
      ),
    );
    process.exitCode = 2;
    return;
  }
  const confirmed =
    yes ||
    (await cliPrompts.confirm(
      choice.deleteFiles
        ? `Delete project "${name}" and its files in ${product().workspacesDir}/${name}/?`
        : `Delete project "${name}"? Its files stay on disk (add --delete-files to remove them).`,
      false,
    ));
  if (!confirmed) return;
  if (await throughServer(name, choice)) return;
  const held = await stacksRefusal(name);
  if (held) {
    const after = nothingChanged(held.body.code)
      ? "; nothing was changed."
      : "";
    console.log(chalk.red(`\n  ${held.body.error}${after}\n`));
    process.exitCode = 1;
    return;
  }
  const retired = retireChoicesAfter(name);
  if (choice.deleteFiles) {
    try {
      await deleteWorkspaceDirectory(name, {
        deleteUnpushed: choice.deleteUnpushed === true,
      });
    } catch (e) {
      if (!(e instanceof UnpushedWorkError)) throw e;
      console.log(chalk.red(`\n  ${e.message}; nothing was changed.`));
      printUnpushed({ directory: e.work });
      process.exitCode = 1;
      return;
    }
  }
  deleteWorkspaceConfig(name);
  retired();
  console.log(chalk.green(`\n  ✓ Deleted project: ${name}\n`));
}
