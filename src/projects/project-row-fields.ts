import {
  approvalsView,
  readPolicySetting,
  writesNow,
} from "../approvals/approval-policy.js";
import {
  readDenConfig,
  readInstallMode,
  readUserConfig,
  type InstallMode,
} from "../shared/den-config.js";
import { projectHubLoop } from "../hub-link/hub-loop.js";

function installMode(user: ReturnType<typeof readUserConfig>): InstallMode {
  try {
    return readInstallMode(user, {
      install_mode: readDenConfig().install_mode,
    });
  } catch {
    return "strict";
  }
}

export function projectApprovals(raw: unknown): {
  approvals_policy: string | null;
  approvals_watch: string[];
  approvals_critical: string[];
  approvals_writes: Record<string, string>;
  approvals_writes_now: Record<string, string>;
  approvals_writes_same: Record<string, string>;
} {
  const v = approvalsView(raw);
  const user = readUserConfig();
  return {
    approvals_policy: v.policy,
    approvals_watch: v.watch,
    approvals_critical: v.critical,
    approvals_writes: v.writes,
    approvals_writes_same: writesNow(
      installMode(user),
      readPolicySetting(user.approvals),
      { ...readPolicySetting(raw), writes: undefined },
    ),
    approvals_writes_now: writesNow(
      installMode(user),
      readPolicySetting(user.approvals),
      readPolicySetting(raw),
    ),
  };
}

export const hubLoopFields = (ws: unknown) => {
  const l = projectHubLoop(ws);
  return { hub_delivery_loop: l.on, hub_delivery_loop_extra: l.extra };
};
