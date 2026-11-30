import chalk from "chalk";
import Table from "cli-table3";

export function newTable(
  opts: Table.TableConstructorOptions = {},
  colour: boolean = chalk.level > 0,
): Table.Table {
  if (colour) return new Table(opts);
  return new Table({
    ...opts,
    style: { ...(opts.style ?? {}), head: [], border: [] },
  });
}
