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

const AWAY_WHY: Record<string, string> = {
  stopped: "you are stopped",
  missing: "Den has no agent by that name (missing)",
  turn: "your turn is still running",
  draft: "there is unsent text in your input box",
  dialog: "a question or permission prompt is open on your screen",
  waiting: "you are waiting on your person",
  recent_output: "your screen is still changing",
  not_at_prompt: "your input prompt isn't on your screen",
  unreadable: "your screen can't be read",
};

async function inputStateNow(
  agent: string,
  waiting: () => ReadonlySet<string>,
) {
  const [{ webDeps }, ops] = await Promise.all([
    import("../../agents/agent-routes.js"),
    import("../../agents/agent-ops.js"),
  ]);
  return ops.agentInputState(webDeps(), agent, waiting());
}

const codeOf = (agent: string, state: string | undefined): string | null =>
  state === "stopped" || state === "missing" ? state : busyReasonOf(agent);

const promptCheck = (waiting: () => ReadonlySet<string>) => {
  const seen = new Map<string, string>();
  return {
    atPrompt: async (agent: string) => {
      const state = await inputStateNow(agent, waiting);
      seen.set(agent, state);
      return state === "idle";
    },
    awayCode: (agent: string) => codeOf(agent, seen.get(agent)),
    awayWhy: (agent: string) => {
      const code = codeOf(agent, seen.get(agent));
      return code ? (AWAY_WHY[code] ?? code) : null;
    },
  };
};

export const gateHolderDeps = (waiting: () => ReadonlySet<string>) => ({
  ...promptCheck(waiting),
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
