import type { OnboardCheck } from "./doctor-onboard.js";
import { getStateDir } from "../shared/paths.js";
import { product } from "../shared/product.js";

export async function serverAgentRows() {
  try {
    const { serverAgentRow } = await import("./doctor-server-agent.js");
    const { freshDen } = await import("../ui/cli/server-agent-ops.js");
    const { peopleWebUrl } = await import("../shared/agent-links.js");
    return serverAgentRow(
      getStateDir(),
      await freshDen(),
      product().title,
      peopleWebUrl(),
    );
  } catch {
    return { lines: [] as string[], check: null };
  }
}

export async function routeAgentsRows() {
  try {
    const { routeAgentsRow } = await import("./doctor-route-agents.js");
    const { GateStore } = await import("../gate/store.js");
    return routeAgentsRow(new GateStore(), product().cli);
  } catch {
    return { lines: [] as string[], check: null };
  }
}

export const AGENT_ROW_SOURCES = [routeAgentsRows, serverAgentRows];

export async function agentRowChecks(): Promise<OnboardCheck[]> {
  const checks: OnboardCheck[] = [];
  for (const row of AGENT_ROW_SOURCES) {
    const found = (await row()).check;
    if (found) checks.push(found);
  }
  return checks;
}
