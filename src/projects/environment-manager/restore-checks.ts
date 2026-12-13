import { hidesServices, stacksOf } from "../stacks/targets.js";
import { checkServiceHealth } from "./health.js";
import {
  machineBootedAt,
  mayStillBeUp,
  type HealthVerdict,
  type PrunedWhy,
} from "./restore-on-boot.js";
import { resolveService, type DaemonRecord } from "./service-runner.js";

export function restoreChecks(
  records: readonly DaemonRecord[],
  o: {
    pruned?: ReadonlyMap<string, PrunedWhy>;
    running: Set<string> | null;
  },
): {
  mayBeUp: (address: string) => boolean;
  health: (workspace: string, address: string) => Promise<HealthVerdict>;
} {
  return {
    mayBeUp: mayStillBeUp(records, {
      ...o,
      bootedAt: machineBootedAt(),
      hidden: (d) => hidesServices(d, (d.workspaces ?? []).flatMap(stacksOf)),
    }),
    health: async (workspace, address) => {
      const resolved = resolveService(address, workspace);
      if (!resolved) return null;
      const h = (await checkServiceHealth(resolved, "local")).health;
      return h === "ok" || h === "error" ? h : null;
    },
  };
}
