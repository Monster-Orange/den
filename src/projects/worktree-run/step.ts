import { collectLifecycleExec } from "../lifecycle-exec.js";
import {
  checkServiceHealth,
  findDaemonByAddress,
  isDaemonVerifiablyDead,
  prepareServiceSecretEnv,
  resolveService,
  runServiceCommand,
} from "../environment-manager/service-runner.js";
import { getAskingSudoEnv } from "../../secrets/sudo-store.js";
import { RUN_MARK } from "./marked.js";
import type { Step } from "./runs.js";
import type { WorktreeRun } from "./store.js";

export const isRunning = (address: string): boolean => {
  const record = findDaemonByAddress(address);
  return !!record && !isDaemonVerifiablyDead(record);
};

const STOP_WAIT_MS = 5_000;
const STOP_POLL_MS = 250;

export interface StepDeps {
  env: () => NodeJS.ProcessEnv;
  prewarm: () => void;
}

export const runStep = async (
  s: StepDeps,
  run: WorktreeRun,
  cmd: "up" | "down",
  folder: boolean,
): Promise<Step> => {
  const resolved = resolveService(run.address, run.workspace);
  if (!resolved)
    return { ok: false, error: `Den no longer knows ${run.address}` };
  if (!folder) s.prewarm();
  const r = await collectLifecycleExec(
    {
      resolved,
      cmd,
      workspace: run.workspace,
      env: {
        E2E_ENVIRONMENT: "local",
        ...(folder ? { ...getAskingSudoEnv(), [RUN_MARK]: run.id } : s.env()),
      },
    },
    {
      run: (options) =>
        runServiceCommand({
          ...options,
          ownRun: run.id,
          ...(folder ? { folder: { dir: run.dir, command: run.command } } : {}),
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

export async function mainIsRunning(
  address: string,
  workspace: string,
): Promise<boolean> {
  if (isRunning(address)) return true;
  const resolved = resolveService(address, workspace);
  if (!resolved) return false;
  return (await checkServiceHealth(resolved, "local")).health === "ok";
}

async function stops(running: () => Promise<boolean>): Promise<boolean> {
  for (let waited = 0; ; waited += STOP_POLL_MS) {
    if (!(await running())) return true;
    if (waited >= STOP_WAIT_MS) return false;
    await new Promise((done) => setTimeout(done, STOP_POLL_MS));
  }
}

export const stopsAnswering = (run: WorktreeRun): Promise<boolean> =>
  stops(async () => {
    const resolved = resolveService(run.address, run.workspace);
    if (!resolved) return false;
    return (await checkServiceHealth(resolved, "local")).health === "ok";
  });

export async function stopMain(s: StepDeps, run: WorktreeRun): Promise<Step> {
  const down = await runStep(s, run, "down", false);
  if (!down.ok) return down;
  if (await stops(() => mainIsRunning(run.address, run.workspace))) return down;
  return {
    ok: false,
    stillAnswers: true,
    error: `${run.address} still answers its health check after the main checkout was stopped, so nothing was started. If it stops within 2 minutes, Den starts the main checkout again`,
  };
}
