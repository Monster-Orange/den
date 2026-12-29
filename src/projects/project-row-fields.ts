import { approvalsView } from "../approvals/approval-policy.js";
import { projectHubLoop } from "../hub-link/hub-loop.js";

export function projectApprovals(raw: unknown): {
  approvals_policy: string | null;
  approvals_watch: string[];
  approvals_critical: string[];
  approvals_writes: Record<string, string>;
} {
  const v = approvalsView(raw);
  return {
    approvals_policy: v.policy,
    approvals_watch: v.watch,
    approvals_critical: v.critical,
    approvals_writes: v.writes,
  };
}

export const hubLoopFields = (ws: unknown) => {
  const l = projectHubLoop(ws);
  return { hub_delivery_loop: l.on, hub_delivery_loop_extra: l.extra };
};
