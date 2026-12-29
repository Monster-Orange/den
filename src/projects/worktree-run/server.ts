import { resolveService } from "../environment-manager/service-runner.js";
import type { ResolvedService } from "../../shared/types/index.js";
import type { WorktreeRunDeps } from "../../approvals/worktree-run-held.js";
import { runFailures, type RunFailure } from "./failures.js";
import { isRunning, mainIsRunning, runStep } from "./step.js";
import { stopRun } from "./stop.js";
import { worktreeTarget } from "./target.js";
import {
  endRun,
  startRun,
  sweepRuns,
  type Ended,
  type RunDeps,
} from "./runs.js";
import { listRuns, type WorktreeRun } from "./store.js";

export type { RunFailure };

export interface WorktreeServerDeps {
  urlFor: (resolved: ResolvedService) => string | null;
  env: () => NodeJS.ProcessEnv;
  prewarm: () => void;
  endedAgents: (agents: string[]) => Promise<ReadonlyMap<string, unknown>>;
  now?: () => number;
}

export interface WorktreeServer extends WorktreeRunDeps {
  end: (address: string) => Promise<Ended>;
  failures: () => RunFailure[];
  sweep: () => Promise<void>;
  runs: () => (WorktreeRun & { url: string | null })[];
}

export function worktreeServer(s: WorktreeServerDeps): WorktreeServer {
  const now = s.now ?? Date.now;
  const failed = runFailures(now, isRunning);
  let ended: ReadonlyMap<string, unknown> = new Map();
  const deps: RunDeps = {
    now,
    agentLive: (run) => !ended.has(run.agent),
    mainRunning: mainIsRunning,
    up: async (run, folder) => {
      const r = await runStep(s, run, "up", folder);
      if (!folder && !r.ok)
        failed.note({
          kind: "restore",
          address: run.address,
          agent: run.agent,
          error: r.error ?? "it failed",
          mainBack: false,
        });
      return r;
    },
    down: (run) => runStep(s, run, "down", false),
    stop: (run) => stopRun(s, run),
  };

  return {
    target: (service, workspace, worktree, agent) =>
      worktreeTarget(s.urlFor, service, workspace, worktree, agent),
    start: async (ask) => {
      failed.forget(ask.address);
      const r = await startRun(deps, ask);
      if (!r.ok && r.code === "failed")
        failed.note({
          kind: "start",
          address: ask.address,
          agent: ask.agent,
          error: r.error,
          mainBack: r.mainBack,
        });
      const resolved = resolveService(ask.address, ask.workspace);
      const url = resolved ? s.urlFor(resolved) : null;
      if (r.ok)
        return {
          ok: true,
          service: ask.address,
          url,
          ...(url ? {} : { note: "this service has no address" }),
          endsAt: new Date(r.run.endsAt).toISOString(),
          end: "call service_try with this service and end: true",
        };
      return r.code === "held"
        ? {
            ok: false,
            error: `${ask.address} is running from ${r.holder.agent}'s worktree until ${new Date(r.holder.endsAt).toISOString()}`,
          }
        : { ok: false, error: r.error, mainBack: r.mainBack };
    },
    end: (address) => endRun(deps, address),
    sweep: async () => {
      const agents = listRuns().map((r) => r.agent);
      if (!agents.length) return;
      ended = await s.endedAgents(agents);
      await sweepRuns(deps);
    },
    runs: () =>
      listRuns().map((run) => {
        const resolved = resolveService(run.address, run.workspace);
        return { ...run, url: resolved ? s.urlFor(resolved) : null };
      }),
    failures: failed.list,
  };
}
