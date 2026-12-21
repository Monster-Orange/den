export const LOWER_WIDENS: readonly string[] = [
  "agents.unasked_exit_window_minutes",
  "agents.lock_wait_minutes",
];
export const SAFE_AT_ZERO: readonly string[] = [
  "agents.unasked_exit_window_minutes",
];

export const ZERO_IS_UNLIMITED: readonly string[] = [
  "agents.max_concurrent",
  "agents.max_per_project",
  "sessions.max_concurrent",
  "agents.resume.load_ceiling",
  "agents.exited_shell_minutes",
];

export const nameArray = (v: unknown): string[] | null =>
  v === undefined || v === null
    ? []
    : Array.isArray(v) && v.every((x) => typeof x === "string")
      ? (v as string[])
      : null;
