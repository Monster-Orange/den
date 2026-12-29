import { randomUUID } from "node:crypto";
import {
  dropRun,
  listRuns,
  runHolding,
  saveRun,
  type WorktreeRun,
} from "./store.js";

export const RUN_MS = 60 * 60 * 1000;
const GONE_WAIT_MS = 2 * 60 * 1000;
const GONE_POLL_MS = 250;

export interface Step {
  ok: boolean;
  error?: string;
  stillAnswers?: boolean;
}

export interface RunDeps {
  now: () => number;
  agentLive: (run: WorktreeRun) => boolean;
  mainRunning: (address: string, workspace: string) => Promise<boolean>;
  up: (run: WorktreeRun, folder: boolean) => Promise<Step>;
  down: (run: WorktreeRun) => Promise<Step>;
  stop: (run: WorktreeRun) => Promise<Step>;
}

export type RunAsk = Pick<
  WorktreeRun,
  "address" | "workspace" | "agent" | "dir" | "branch" | "command"
>;

export type Started =
  | { ok: true; run: WorktreeRun }
  | { ok: false; code: "held"; holder: WorktreeRun }
  | { ok: false; code: "failed"; error: string; mainBack: boolean | null };

export type Ended =
  | { ok: true; mainBack: boolean | null; error?: string }
  | { ok: false; error: string };

const busy = new Map<string, Promise<unknown>>();
const inHand = new Set<string>();

function inTurn<T>(address: string, work: () => Promise<T>): Promise<T> {
  const next = (busy.get(address) ?? Promise.resolve()).then(work, work);
  busy.set(
    address,
    next.catch(() => undefined),
  );
  return next;
}

const tried = (step: () => Promise<Step>): Promise<Step> =>
  step().catch((e: Error) => ({ ok: false, error: e.message }));

async function finish(d: RunDeps, run: WorktreeRun): Promise<Ended> {
  const stopped = await tried(() => d.stop(run));
  if (!stopped.ok)
    return { ok: false, error: stopped.error ?? "it could not be stopped" };
  dropRun(run.address);
  if (!run.mainRan) return { ok: true, mainBack: null };
  const up = await tried(() => d.up(run, false));
  return up.ok
    ? { ok: true, mainBack: true }
    : { ok: true, mainBack: false, error: up.error };
}

async function restoreWhenGone(d: RunDeps, run: WorktreeRun): Promise<void> {
  for (let waited = 0; waited < GONE_WAIT_MS; waited += GONE_POLL_MS) {
    await new Promise((done) => setTimeout(done, GONE_POLL_MS).unref());
    if (runHolding(run.address)) return;
    if (await d.mainRunning(run.address, run.workspace)) continue;
    await inTurn(run.address, async () => {
      if (!runHolding(run.address)) await tried(() => d.up(run, false));
    });
    return;
  }
}

export function startRun(d: RunDeps, ask: RunAsk): Promise<Started> {
  return inTurn(ask.address, async (): Promise<Started> => {
    const holder = runHolding(ask.address);
    if (holder) return { ok: false, code: "held", holder };
    const mainRan = await d.mainRunning(ask.address, ask.workspace);
    const now = d.now();
    const run: WorktreeRun = {
      ...ask,
      id: randomUUID(),
      startedAt: now,
      endsAt: now + RUN_MS,
      mainRan,
      starting: true,
    };
    inHand.add(run.id);
    saveRun(run);
    const failed = async (error: string): Promise<Started> => {
      const back = await finish(d, run);
      inHand.delete(run.id);
      return {
        ok: false,
        code: "failed",
        error,
        mainBack: back.ok ? back.mainBack : run.mainRan ? false : null,
      };
    };
    if (mainRan) {
      const down = await tried(() => d.down(run));
      if (!down.ok) {
        dropRun(run.address);
        if (down.stillAnswers)
          void restoreWhenGone(d, run).catch(() => undefined);
        return {
          ok: false,
          code: "failed",
          error: down.error ?? "the main checkout's run could not be stopped",
          mainBack: null,
        };
      }
    }
    const up = await tried(() => d.up(run, true));
    if (!up.ok) return failed(up.error ?? "it did not start");
    const ready: WorktreeRun = { ...run, starting: false };
    saveRun(ready);
    return { ok: true, run: ready };
  });
}

export function endRun(
  d: RunDeps,
  address: string,
  id?: string,
): Promise<Ended> {
  return inTurn(address, async (): Promise<Ended> => {
    const run = runHolding(address);
    return run && (!id || run.id === id)
      ? finish(d, run)
      : { ok: true, mainBack: null };
  });
}

export async function sweepRuns(d: RunDeps): Promise<void> {
  for (const run of listRuns()) {
    const leftHalfStarted = run.starting && !inHand.has(run.id);
    if (leftHalfStarted || d.now() >= run.endsAt || !d.agentLive(run))
      await endRun(d, run.address, run.id).catch(() => undefined);
  }
}
