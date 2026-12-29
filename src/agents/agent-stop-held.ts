import {
  withWorktreeRun,
  type WorktreeRunDeps,
} from "../approvals/worktree-run-held.js";
import { recordAction } from "../logs-audit/audit.js";
import { attentionWaiting } from "../notifications/notification-service.js";
import { heldActions, type HeldActionDeps } from "../approvals/held-actions.js";
import type { ApprovalQueue } from "../approvals/approvals.js";
import type { HeldAction, HeldActions } from "../approvals/approval-routes.js";
import { webDeps } from "./agent-route-base.js";
import { rehearsalActions } from "../projects/rehearsal/held.js";
import { sweepAtStart } from "../projects/rehearsal/run.js";
import { setRemoveBlockers } from "./remove-blockers.js";
import { liveAgentRestartAction } from "./agent-restart-held.js";
import type { AgentsResolved } from "./deps-cli.js";
import {
  checkAgentStop,
  runAgentStop,
  type AgentStopArgs,
  type StopBlocker,
} from "./agent-stop-cli.js";

export function stopBlockers(
  queue: () => ApprovalQueue | undefined,
): (agent: string) => StopBlocker[] {
  return (agent) => [
    ...(queue()
      ?.pending()
      .some((a) => a.agent === agent && a.action !== "agent_stop")
      ? (["held_write"] as const)
      : []),
    ...(attentionWaiting().get(agent) === "asked"
      ? (["open_ask"] as const)
      : []),
  ];
}

export function agentStopAction(
  queue: () => ApprovalQueue | undefined,
  deps: () => AgentsResolved = webDeps,
): HeldAction {
  const blockers = stopBlockers(queue);
  return {
    async check(a, who) {
      const c = await checkAgentStop(deps(), a, who ?? {}, { blockers });
      return c.ok ? { ...c, args: { ...c.args } } : c;
    },
    run: (a) =>
      runAgentStop(deps(), a as unknown as AgentStopArgs, {
        blockers,
        onLate: (agent, error) =>
          recordAction(null, {
            verb: "agent-stop",
            detail: agent,
            outcome: "refused",
            reason: error,
          }),
      }),
  };
}

export function heldActionsPlus(
  queue: () => ApprovalQueue | undefined,
  d: HeldActionDeps & { worktreeRun?: WorktreeRunDeps },
): HeldActions {
  setRemoveBlockers(stopBlockers(queue));
  void sweepAtStart().catch((e: Error) =>
    console.error(`rehearsal clean-up: ${e.message}`),
  );
  const held = heldActions(d);
  return {
    ...held,
    service_try: withWorktreeRun(held.service_try, d.worktreeRun),
    ...rehearsalActions(),
    agent_stop: agentStopAction(queue),
    agent_restart: liveAgentRestartAction(),
  };
}
