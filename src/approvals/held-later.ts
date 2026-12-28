export interface StartedRun {
  started: true;
  finished: Promise<unknown>;
}

export const startedRun = (finished: Promise<unknown>): StartedRun => ({
  started: true,
  finished,
});

export function laterOf(r: unknown): Promise<unknown> | null {
  const s = r as Partial<StartedRun> | null | undefined;
  return s?.started === true && s.finished instanceof Promise
    ? s.finished
    : null;
}
