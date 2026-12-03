import type { ResolvedService } from "../shared/types/index.js";
import { getSudoEnv, prewarmSudo } from "../secrets/sudo-store.js";
import {
  checkServiceHealth,
  prepareServiceSecretEnv,
  resolveService,
  runServiceCommand,
} from "./environment-manager/service-runner.js";
import { collectLifecycleExec } from "./lifecycle-exec.js";
import { refreshServiceRoutes } from "./stacks/status.js";

export const LOCAL_HEALTH_DEPS = {
  health: (r: ResolvedService) => checkServiceHealth(r, "local"),
  refreshRoutes: refreshServiceRoutes,
};

export function localLifecycle(
  address: string,
  ws: string | undefined,
  cmd: "up" | "restart",
): ReturnType<typeof collectLifecycleExec> {
  const resolved = resolveService(address, ws);
  if (!resolved)
    return Promise.resolve({
      ok: false,
      exitCode: null,
      ready: false,
      lines: [`Den no longer knows a service "${address}"`],
    });
  prewarmSudo();
  return collectLifecycleExec(
    {
      resolved,
      cmd,
      workspace: ws,
      env: { E2E_ENVIRONMENT: "local", ...getSudoEnv() },
    },
    {
      run: runServiceCommand,
      ...LOCAL_HEALTH_DEPS,
      secretEnv: (a, c, w) => prepareServiceSecretEnv(a, c, w),
    },
  );
}
