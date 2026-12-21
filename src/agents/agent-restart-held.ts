import { recordAction } from "../logs-audit/audit.js";
import type { HeldAction } from "../approvals/approval-routes.js";
import { embedDelivery } from "../hub-link/hub-delivery.js";
import { webDeps } from "./agent-route-base.js";
import type { AgentsResolved } from "./deps-cli.js";
import {
  checkAgentRestart,
  runAgentRestart,
  type AgentRestartArgs,
  type AgentRestartResult,
  type AgentRestartTrail,
} from "./agent-restart-cli.js";

export interface AgentRestartActionDeps {
  deps?: () => AgentsResolved;
  tell?: (agent: string, text: string) => void | Promise<unknown>;
  slot?: (id: string) => Promise<() => void>;
}

export function lateText(r: AgentRestartResult): string {
  return [
    "from: Den, about your own agent_restart",
    `restarted: ${r.restarted.join(", ") || "none"}`,
    `not back: ${r.notBack.map((x) => `${x.agent} (${x.code})`).join(", ") || "none"}`,
  ].join("\n");
}

function trail(e: AgentRestartTrail): void {
  recordAction(null, {
    verb: "agents",
    detail: `restart ${e.agent} in ${e.workspace} (at its next idle), same conversation, asked by ${e.by}: ${e.reason}`,
    ...(e.ok ? {} : { outcome: "refused" as const, reason: e.why }),
  });
}

async function relayTell(agent: string, text: string): Promise<void> {
  const dv = embedDelivery({
    id: `agent-restart:${agent}:${Date.now()}`,
    agent,
    project: "",
    origin: "den",
    text,
    at: Date.now(),
  });
  const { relayMessage } = await import("../hub-link/hub-delivery-service.js");
  if (await relayMessage(dv)) return;
  const { tellHeldAsker } = await import("../ui/server/tell-held-asker.js");
  await tellHeldAsker(agent, text, () => new Set());
}

async function queueSlot(id: string): Promise<() => void> {
  const { restartQueue } =
    await import("../ui/server/restart-queue-service.js");
  await restartQueue().add({ id, why: "tools", run: async () => true });
  return () => undefined;
}

export function agentRestartAction(o: AgentRestartActionDeps = {}): HeldAction {
  const deps = o.deps ?? webDeps;
  return {
    async check(a, who) {
      const c = await checkAgentRestart(deps(), a, who ?? {});
      return c.ok ? { ...c, args: { ...c.args } } : c;
    },
    run: (a, asked) => {
      const asker = asked?.agent;
      return runAgentRestart(deps(), a as unknown as AgentRestartArgs, {
        by: asker ?? "a person",
        trail,
        ...(o.slot ? { slot: o.slot } : {}),
        ...(asker && o.tell
          ? { onLate: (r) => void o.tell!(asker, lateText(r)) }
          : {}),
      });
    },
  };
}

export function liveAgentRestartAction(): HeldAction {
  return agentRestartAction({ tell: relayTell, slot: queueSlot });
}
