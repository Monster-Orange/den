import chalk from "chalk";

export function isNotice(line: string): boolean {
  return /^(Warning: |adopted )/.test(line.trim());
}

export function printNotice(line: string): void {
  const l = line.trim();
  console.log(
    l.startsWith("Warning: ")
      ? chalk.yellow(`  ⚠ ${l.slice("Warning: ".length)}`)
      : chalk.gray(`  • ${l}`),
  );
}
