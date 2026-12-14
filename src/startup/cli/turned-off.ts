import chalk from "chalk";
import { product } from "../../shared/product.js";
import {
  activateProject,
  createProject as create,
  useProject,
} from "../../projects/project-activation.js";

export function sayTurnedOff(name: unknown): void {
  if (typeof name !== "string") return;
  console.log(
    chalk.gray(
      `    Turned off the empty project "${name}". Undo: ${product().cli} workspace activate ${name}\n`, // words-ok: the command is named workspace
    ),
  );
}

export function turnOn(verb: "activate" | "use", name: string): void {
  const done =
    verb === "use" ? "Activated and focused project" : "Activated project";
  const { deactivated } = (verb === "use" ? useProject : activateProject)(name);
  console.log(chalk.green(`\n  ✓ ${done}: ${chalk.bold(name)}\n`));
  sayTurnedOff(deactivated);
}

export function createProject(
  ...args: Parameters<typeof create>
): ReturnType<typeof create> {
  const made = create(...args);
  sayTurnedOff(made.deactivated);
  return made;
}
