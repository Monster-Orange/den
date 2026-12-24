import * as path from "path";
import type { Delivery } from "../../hub-link/hub-delivery.js";
import { getStateDir } from "../../shared/paths.js";
import { readRecord as readAgentRecord } from "../../shared/agents/records.js";
import { busyReasonOf } from "../../agents/busy-reason.js";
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

async function atPrompt(
  agent: string,
  waiting: () => ReadonlySet<string>,
): Promise<boolean> {
  const [{ webDeps }, ops] = await Promise.all([
    import("../../agents/agent-routes.js"),
    import("../../agents/agent-ops.js"),
  ]);
  const state = await ops.agentInputState(webDeps(), agent, waiting());
  return state === "idle";
}

export const gateHolderDeps = (waiting: () => ReadonlySet<string>) => ({
  atPrompt: (agent: string) => atPrompt(agent, waiting),
  awayWhy: (agent: string) => busyReasonOf(agent),
  tell: async (agent: string, text: string, id: string) => {
    const [{ webDeps }, ops] = await Promise.all([
      import("../../agents/agent-routes.js"),
      import("../../agents/agent-ops.js"),
    ]);
    return ops.typeIntoAgent(webDeps(), agent, text, {
      onceId: id,
      onDraft: "refuse",
    });
  },
  relay: async (dv: Delivery) =>
    (await import("../../hub-link/hub-delivery-service.js")).relayMessage(dv),
  install: path.resolve(getStateDir()),
  projectOf: (agent: string) =>
    readAgentRecord(getStateDir(), agent)?.workspace ?? null,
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
