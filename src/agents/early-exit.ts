const EARLY_LINES_SAID = 3;

export function earlyExitAnswer(
  id: string,
  early: { exitCode?: number; tail: string[]; sessionName: string },
  warnings: readonly string[] = [],
): Record<string, unknown> {
  const code = early.exitCode === undefined ? "" : ` (exit ${early.exitCode})`;
  const last = early.tail.slice(-EARLY_LINES_SAID);
  const said = last.length
    ? `. Its last ${last.length === 1 ? "line" : `${last.length} lines`}: ${last.join(" / ")}`
    : ". It printed nothing";
  return {
    ok: false,
    error: `agent ${id} exited at once${code}${said}`,
    code: "exited_at_once",
    ...(early.exitCode === undefined ? {} : { exitCode: early.exitCode }),
    tail: early.tail,
    session: early.sessionName,
    ...(warnings.length ? { warnings } : {}),
  };
}
