import { type AgentsResolved, refused } from "./deps-cli.js";
import { stopAgent } from "./lifecycle-cli.js";

export async function stopForRelaunch(
  d: AgentsResolved,
  agent: { id: string; workspace: string },
  o: { due: boolean; auto: boolean },
): Promise<void> {
  const stopped = await stopAgent(d, agent.id, agent.workspace, {
    swap: true,
    ...(o.due ? { relaunch: { auto: o.auto } } : {}),
  });
  if (!stopped.stillStopping) return;
  throw refused(
    o.due
      ? `agent ${agent.id} is still stopping; Den relaunches it once it has stopped`
      : `agent ${agent.id} is still stopping; try again`,
  );
}
