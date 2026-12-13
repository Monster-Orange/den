import { attentionWaiting } from "../../notifications/notification-service.js";
import { recordAction } from "../../logs-audit/audit.js";
import { leadCandidates, pickLead } from "./lead-routing.js";

export async function holderIdle(agent: string): Promise<boolean> {
  if (attentionWaiting().get(agent) === "permission") return true;
  const [{ webDeps }, ops] = await Promise.all([
    import("../../agents/agent-routes.js"),
    import("../../agents/agent-ops.js"),
  ]);
  const d = webDeps();
  if ((await ops.agentDialogKind(d, agent)) !== null) return true;
  const state = await ops.agentInputState(d, agent);
  return state === "stopped" || state === "missing";
}

export const gateHolderDeps = () => ({
  holderIdle,
  leadOf: async (project: string, agent: string) =>
    pickLead(await leadCandidates(), project, agent),
  audit: (a: { id: string; text: string; project: string }) =>
    void recordAction(null, {
      verb: "gate-end",
      detail: `${a.id}: ${a.text}`,
      targetWorkspace: a.project,
    }),
});
