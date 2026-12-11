import {
  checkServiceHealth,
  prepareServiceSecretEnv,
  resolveService,
  runServiceCommand,
} from "../../projects/environment-manager/service-runner.js";
import { collectLifecycleExec } from "../../projects/lifecycle-exec.js";
import { getSudoEnv, prewarmSudo } from "../../secrets/sudo-store.js";

export async function tryService(
  address: string,
  ws?: string,
  takeOver?: boolean,
) {
  const resolved = resolveService(address, ws);
  if (!resolved)
    return {
      ok: false,
      exitCode: null,
      ready: false,
      lines: [`Den no longer knows a service "${address}"`],
    };
  prewarmSudo();
  return collectLifecycleExec(
    {
      resolved,
      cmd: "up",
      workspace: ws,
      env: { E2E_ENVIRONMENT: "local", ...getSudoEnv() },
      takeOver,
    },
    {
      run: runServiceCommand,
      health: (r) => checkServiceHealth(r, "local"),
      secretEnv: (a, c, w) => prepareServiceSecretEnv(a, c, w),
    },
  );
}
