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
