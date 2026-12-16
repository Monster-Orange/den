export interface ExitSource {
  exitCode?: number | string | null;
  on(event: "exit", fn: (code: number) => void): unknown;
  off(event: "exit", fn: (code: number) => void): unknown;
}

export function guardUpExit(
  what: string,
  proc: ExitSource = process,
  say: (line: string) => void = (line) => console.error(line),
): () => void {
  const onExit = (code: number): void => {
    if (code !== 0 || (proc.exitCode !== undefined && proc.exitCode !== 0))
      return;
    say(
      `\n  Den stopped before ${what} was started, and nothing says why. Run it again, or check its log.\n`,
    );
    proc.exitCode = 1;
  };
  proc.on("exit", onExit);
  return () => {
    proc.off("exit", onExit);
  };
}
