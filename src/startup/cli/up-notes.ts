import chalk from "chalk";
import { readDenConfig } from "../../shared/den-config.js";
import { product } from "../../shared/product.js";

export function sayAutostartNotes(skippedOff: string[]): void {
  if (skippedOff.length > 0) {
    console.log(
      chalk.gray(
        `  Skipping (auto-start off): ${skippedOff.join(", ")} ` +
          `(toggle in the web ⋮ menu, or start explicitly with \`${product().cli} up <repo>\`)\n`,
      ),
    );
  }
  const staleOptional = (
    readDenConfig().graph as { optional?: string[] } | undefined
  )?.optional;
  if (staleOptional?.length) {
    console.log(
      chalk.gray(
        "  Note: config graph.optional is no longer used — toggle auto-start per system in the web ⋮ menu (or workspaces.yml).\n",
      ),
    );
  }
}
