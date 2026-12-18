import { queueLine } from "../../hub-link/queued-line.js";
import { readRecord } from "../../shared/agents/records.js";
import { SERVER_AGENT_ID } from "../../shared/agents/server-agent.js";
import { getStateDir } from "../../shared/paths.js";
import { uiRestartWaitSeconds } from "../../shared/den-config.js";
import { tellBack } from "../../updates/server-restart.js";

export async function tellHeldAsker(
  agent: string,
  text: string,
  held: () => Set<string>,
  hooks: { held?: () => void; cleared?: () => void; waitMs?: number } = {},
): Promise<string> {
  const ops = await import("../../agents/agent-ops.js");
  const { webDeps } = await import("../../agents/agent-routes.js");
  const d = webDeps();
  const server = agent === SERVER_AGENT_ID;
  const recordId = readRecord(getStateDir(), agent)?.recordId;
  return tellBack(text, {
    state: () =>
      server
        ? ops.serverAgentInputState(d)
        : ops.agentInputState(d, agent, held()),
    type: (t) => ops.typeIntoAgent(d, agent, t, { recordId }),
    queue: (t) => queueLine(getStateDir(), agent, t),
    dialog: () =>
      server
        ? ops.serverAgentDialogOpen(d)
        : ops.agentDialogKind(d, agent).then((k) => k !== null),
    held: hooks.held,
    cleared: hooks.cleared,
    waitMs: hooks.waitMs ?? uiRestartWaitSeconds() * 1000,
  });
}
