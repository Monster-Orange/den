export const END_GRACE_MS = 2_000;

export interface Ending {
  exitCode?: number | string | null;
  exit(code: number): void;
}

export function endProcess(
  code: number,
  proc: Ending = process,
  graceMs = END_GRACE_MS,
): void {
  proc.exitCode = code;
  setTimeout(() => proc.exit(code), graceMs).unref();
}
