import { listRecords } from "../shared/agents/records.js";
import { type AgentsResolved, AgentError, refused, usage } from "./deps-cli.js";
import { sessionOf } from "./start-cli.js";
import { hostSessions, removeRecords } from "./relaunch-cli.js";
import { isStoppedState, rowState } from "./rows-cli.js";
import { moveAgent, stopAgent } from "./lifecycle-cli.js";

export interface WorkspaceAgent {
  id: string;
  name?: string;
  running: boolean;
}

export interface WorkspaceAgentsDone {
  stopped: string[];
  moved: { id: string; pending: boolean }[];
}

export async function workspaceAgents(
  d: AgentsResolved,
  ws: string,
): Promise<WorkspaceAgent[]> {
  const recs = listRecords(d.stateDir()).filter((r) => r.workspace === ws);
  if (!recs.length) return [];
  const sessions = await hostSessions(d);
  return recs.map((r) => ({
    id: r.id,
    ...(r.displayName ? { name: r.displayName } : {}),
    running: !isStoppedState(rowState(r, sessionOf(sessions, r))),
  }));
}

export async function disposeWorkspaceAgents(
  d: AgentsResolved,
  ws: string,
  how: "stop" | "move" | undefined,
  to?: string,
): Promise<WorkspaceAgentsDone> {
  const done: WorkspaceAgentsDone = { stopped: [], moved: [] };
  const list = await workspaceAgents(d, ws);
  if (!list.length) return done;
  if (how === undefined) {
    const names = list.map((a) => a.name ?? a.id).join(", ");
    throw new AgentError(
      `project "${ws}" has ${list.length} ${list.length === 1 ? "agent" : "agents"} (${names}): stop them, or move them to another project`,
      { status: 409, code: "has_agents" },
    );
  }
  if (how === "move") {
    if (!to) throw usage("give the project to move its agents to");
    if (to === ws) throw usage(`move its agents to another project, not ${ws}`);
    if (!d.workspaceExists(to))
      throw refused(`there is no project "${to}"`, [], 404);
    for (const a of list) {
      if (!a.running) {
        await moveAgent(d, a.id, ws, to, "now");
        done.moved.push({ id: a.id, pending: false });
      } else {
        void moveAgent(d, a.id, ws, to, "after-turn").catch(async () => {
          try {
            await stopAgent(d, a.id, ws, { swap: true });
            await moveAgent(d, a.id, ws, to, "now");
          } catch {
            /* empty */
          }
        });
        done.moved.push({ id: a.id, pending: true });
      }
    }
    return done;
  }
  for (const a of list)
    if (a.running) {
      await stopAgent(d, a.id, ws);
      done.stopped.push(a.id);
    }
  await removeRecords(
    d,
    listRecords(d.stateDir()).filter((r) => r.workspace === ws),
  );
  return done;
}
