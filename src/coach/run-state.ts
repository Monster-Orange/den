import type { CoachReport } from "./breakdown.js";
import type { CoachFailReason } from "./page-shape.js";
import { redactSecrets } from "../secrets/redact.js";
import { CoachRunError, retryHelps } from "./run-error.js";

export { CoachRunError, classifyReadError, retryHelps } from "./run-error.js";

export interface RunFailed {
  at: string;
  error: string;
  agentId?: string;
  reasonCode?: CoachFailReason;
  retryHelps?: boolean;
}

export interface RunSnapshot {
  running: boolean;
  progress: { done: number; total: number } | null;
  failed: RunFailed | null;
}

export type RunOutcome =
  | { ok: true; report: CoachReport }
  | { ok: false; error: string };

export interface RunTracker {
  snapshot: () => RunSnapshot;
  start: (
    run: (
      progress: (done: number, total: number) => void,
    ) => Promise<CoachReport>,
    now: () => number,
  ) => Promise<RunOutcome>;
}

export function createRunTracker(): RunTracker {
  let running: Promise<RunOutcome> | null = null;
  let progress: { done: number; total: number } | null = null;
  let failed: RunFailed | null = null;
  return {
    snapshot: () => ({
      running: running !== null,
      progress: running ? progress : null,
      failed,
    }),
    start: (run, now) => {
      progress = null;
      const go = (async (): Promise<RunOutcome> => {
        try {
          const report = await run((done, total) => {
            progress = { done, total };
          });
          failed = null;
          return { ok: true, report };
        } catch (e) {
          const message = redactSecrets(String((e as Error)?.message ?? e));
          const named = e instanceof CoachRunError ? e : null;
          failed = {
            at: new Date(now()).toISOString(),
            error: message.slice(0, 300),
            ...(named
              ? {
                  agentId: named.agentId,
                  reasonCode: named.reasonCode,
                  retryHelps: retryHelps(named.reasonCode),
                }
              : {}),
          };
          return { ok: false, error: message };
        }
      })();
      running = go;
      void go.then(() => {
        if (running === go) {
          running = null;
          progress = null;
        }
      });
      return go;
    },
  };
}

export const coachRunTracker: RunTracker = createRunTracker();
