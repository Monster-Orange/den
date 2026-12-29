import {
  findDaemonByAddress,
  hasProcessGroup,
  stopDaemonProcessGroup,
  unregisterDaemon,
} from "../environment-manager/service-runner.js";
import { stopMarked } from "./marked.js";
import type { Step } from "./runs.js";
import { runStep, stopsAnswering, type StepDeps } from "./step.js";
import type { WorktreeRun } from "./store.js";

export async function stopRun(s: StepDeps, run: WorktreeRun): Promise<Step> {
  const record = findDaemonByAddress(run.address);
  const group =
    record && hasProcessGroup(record)
      ? await stopDaemonProcessGroup(record, () => {})
      : null;
  await runStep(s, run, "down", false);
  const left = await stopMarked(run.id);
  if (group === "unstoppable" || left.length)
    return { ok: false, error: "some of its processes are still running" };
  if (!(await stopsAnswering(run)))
    return {
      ok: false,
      error: `${run.address} still answers its health check after the run was stopped`,
    };
  unregisterDaemon(run.address);
  return { ok: true };
}
