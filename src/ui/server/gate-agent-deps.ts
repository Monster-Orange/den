import { getStateDir } from "../../shared/paths.js";
import { readRecord } from "../../shared/agents/records.js";

export const gateAgentDeps = (waiting: () => ReadonlySet<string>) => ({
  projectOf: (agent: string) =>
    readRecord(getStateDir(), agent)?.workspace ?? null,
  atPrompt: async (agent: string): Promise<boolean> => {
    const [{ webDeps }, ops] = await Promise.all([
      import("../../agents/agent-routes.js"),
      import("../../agents/agent-ops.js"),
    ]);
    const state = await ops.agentInputState(webDeps(), agent, waiting());
    return state === "idle";
  },
});
