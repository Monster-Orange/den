import { AgentError, type AgentsResolved } from "./deps-cli.js";
import { askForHandoff } from "./ticks-cli.js";

export async function handoff(
  t: { id: string; ws?: string },
  d: AgentsResolved,
): Promise<number> {
  const rec = await askForHandoff(d, t.id, t.ws);
  d.out(`asked ${rec.id} to write its handoff; Den relaunches it from it`);
  return 0;
}

export async function handoffRoute(
  d: AgentsResolved,
  id: string,
  ws: string,
  body: Record<string, unknown>,
): Promise<{ what: string; json: Record<string, unknown> }> {
  for (const k of Object.keys(body))
    if (k !== "relaunch")
      throw new AgentError(`${k}: unknown field (handoff takes relaunch)`, {
        usage: true,
      });
  const relaunch = body.relaunch === true;
  const rec = await askForHandoff(d, id, ws, undefined, { relaunch });
  return {
    what: `ask ${rec.id} for its handoff in ${ws}${relaunch ? ", then relaunch" : ""}${rec.resumed ? " (resumed to write it)" : ""}`,
    json: {
      ok: true,
      agent: rec.id,
      relaunch,
      ...(rec.resumed ? { resumed: true } : {}),
    },
  };
}
