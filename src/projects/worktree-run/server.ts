import { collectLifecycleExec } from "../lifecycle-exec.js";
import {
  checkServiceHealth,
  findDaemonByAddress,
  isDaemonVerifiablyDead,
  prepareServiceSecretEnv,
  resolveService,
  runServiceCommand,
} from "../environment-manager/service-runner.js";
import { serviceSecretEnvSpec } from "../environment-manager/service-secret-spec.js";
import { isProductionEnv } from "../../shared/den-config.js";
import { readManifest } from "../manifest/read-manifest.js";
import { placementRefusal, servicePlacement } from "../manifest/placement.js";
import type { ResolvedService } from "../../shared/types/index.js";
import type {
  WorktreeRunDeps,
  WorktreeTarget,
} from "../../approvals/worktree-run-held.js";
import { findWorktree, type CheckoutRefusal } from "./checkout.js";
import { commandIn, type CheckoutCommand } from "./command.js";
import {
  endRun,
  startRun,
  sweepRuns,
  type Ended,
  type RunDeps,
  type Step,
} from "./runs.js";
import { listRuns, runHolding, type WorktreeRun } from "./store.js";

const REFUSED: Record<
  CheckoutRefusal | Extract<CheckoutCommand, { ok: false }>["code"],
  string
> = {
  "not-a-worktree": "git lists no such worktree for this service's repo",
  "main-checkout": "that is the main checkout, not a worktree of it",
  "no-branch": "that worktree is on no branch",
  "bad-characters":
    "its folder, branch or command has a control or text-direction character",
  "no-command": 'its manifest declares no local "up" command for this service',
  interactive: 'its "up" needs an interactive terminal',
};

export interface WorktreeServerDeps {
  urlFor: (resolved: ResolvedService) => string | null;
  env: () => NodeJS.ProcessEnv;
  prewarm: () => void;
  endedAgents: (agents: string[]) => Promise<ReadonlyMap<string, unknown>>;
  now?: () => number;
}

export interface WorktreeServer extends WorktreeRunDeps {
  end: (address: string) => Promise<Ended>;
  sweep: () => Promise<void>;
  runs: () => WorktreeRun[];
}

const isRunning = (address: string): boolean => {
  const record = findDaemonByAddress(address);
  return !!record && !isDaemonVerifiablyDead(record);
};

export function worktreeServer(s: WorktreeServerDeps): WorktreeServer {
  const step = async (
    run: WorktreeRun,
    cmd: "up" | "down",
    folder: boolean,
  ): Promise<Step> => {
    const resolved = resolveService(run.address, run.workspace);
    if (!resolved)
      return { ok: false, error: `Den no longer knows ${run.address}` };
    s.prewarm();
    const r = await collectLifecycleExec(
      {
        resolved,
        cmd,
        workspace: run.workspace,
        env: { E2E_ENVIRONMENT: "local", ...s.env() },
      },
      {
        run: (options) =>
          runServiceCommand({
            ...options,
            ownRun: run.id,
            ...(folder
              ? { folder: { dir: run.dir, command: run.command } }
              : {}),
            ...(cmd === "down" ? { force: true } : {}),
          }),
        health: (service) => checkServiceHealth(service, "local"),
        secretEnv: (a, c, w) => prepareServiceSecretEnv(a, c, w),
      },
    );
    return r.ok
      ? { ok: true }
      : { ok: false, error: r.error ?? r.lines.at(-1) ?? "it failed" };
  };

  let ended: ReadonlyMap<string, unknown> = new Map();
  const deps: RunDeps = {
    now: s.now ?? Date.now,
    agentLive: (run) => !ended.has(run.agent),
    mainRunning: async (address, workspace) => {
      if (isRunning(address)) return true;
      const resolved = resolveService(address, workspace);
      if (!resolved) return false;
      return (await checkServiceHealth(resolved, "local")).health === "ok";
    },
    up: (run, folder) => step(run, "up", folder),
    down: (run) => step(run, "down", false),
  };

  const target = (
    service: string,
    workspace: string | undefined,
    worktree: string,
  ): WorktreeTarget => {
    const resolved = resolveService(service, workspace);
    const no = (error: string): WorktreeTarget => ({ ok: false, error });
    if (!resolved || !workspace)
      return no(`Den doesn't know a service "${service}" in this project`);
    if (resolved.stack)
      return no("a compose stack can't run from a worktree yet");
    const holder = runHolding(resolved.address);
    if (holder)
      return no(
        `${resolved.address} is running from ${holder.agent}'s worktree until ${new Date(holder.endsAt).toISOString()}`,
      );
    const manifest = readManifest(resolved.repoPath);
    const refusal = placementRefusal(
      resolved.address,
      servicePlacement(manifest, resolved.subsystem, "local"),
      (e) => isProductionEnv(e),
      "up",
    );
    if (refusal) return no(refusal);
    const tree = findWorktree(resolved.repoPath, worktree);
    if (!tree.ok) return no(`${worktree}: ${REFUSED[tree.code]}`);
    const command = commandIn(tree.dir, resolved.subsystem);
    if (!command.ok) return no(`${tree.dir}: ${REFUSED[command.code]}`);
    return {
      ok: true,
      address: resolved.address,
      workspace,
      dir: tree.dir,
      branch: tree.branch,
      command: command.command,
      secrets: JSON.stringify(serviceSecretEnvSpec(resolved) ?? null),
      url: s.urlFor(resolved),
      mainRunning: isRunning(resolved.address),
    };
  };

  return {
    target,
    start: async (ask) => {
      const r = await startRun(deps, ask);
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
    runs: listRuns,
  };
}
