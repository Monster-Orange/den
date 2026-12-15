import type { AgentsResolved } from "./deps-cli.js";
import { queueLine } from "../hub-link/queued-line.js";
import { agentPagePath } from "../shared/agent-links.js";
import type { AgentRecord } from "../shared/agents/records.js";
import { readPocs } from "../shared/agents/standing.js";
import { recordAction } from "../logs-audit/audit.js";
import { NotificationStore } from "../notifications/notifications.js";

export type TellAgent = (to: string, text: string) => Promise<boolean>;

export const prNumbers = (prs: readonly string[]): string =>
  prs.map((u) => `#${u.slice(u.lastIndexOf("/") + 1)}`).join(", ");

export async function tellWorkerEnded(
  d: AgentsResolved,
  rec: AgentRecord,
  prs: readonly string[],
  tell: TellAgent = (to, text) => queueLine(d.stateDir(), to, text),
): Promise<void> {
  const ws = rec.workspace;
  const name = rec.displayName ?? rec.id;
  recordAction(
    null,
    {
      verb: "agents",
      code: "worker_ended",
      reason: "pr_done",
      target: rec.id,
      targetWorkspace: ws,
      detail: `ended ${rec.id} in ${ws}: every pull request it opened is merged or closed (${prs.join(", ")})`,
    },
    "den",
  );
  new NotificationStore(d.stateDir()).add({
    kind: "service",
    subject: `record:worker-ended:${rec.id}`,
    scope: `workspace/${ws}`,
    text: `${name} was ended: its pull requests are merged or closed (${prNumbers(prs)})`,
    msg: {
      key: "bell.m.workerEnded",
      vars: { name, prs: prNumbers(prs) },
    },
    link: agentPagePath(ws, rec.id),
    resume: { workspace: ws, agent: rec.id },
  });
  const poc = readPocs(d.stateDir())[ws];
  if (poc && poc !== rec.id)
    await tell(
      poc,
      `Den ended ${name} (${rec.id}): its pull requests are merged or closed (${prNumbers(prs)}). Its conversation is kept; resume it with agent_resume.`,
    ).catch(() => false);
}
