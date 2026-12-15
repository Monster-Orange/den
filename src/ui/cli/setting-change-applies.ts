import { line, type ReviewLine } from "../../approvals/review-lines.js";
import { listRecords } from "../../shared/agents/records.js";

export interface AppliesKind {
  restart?: "server";
  atAgentStart?: true;
}

export function appliesLine(kind: AppliesKind, running: string[]): ReviewLine {
  if (kind.restart)
    return line(
      "Den reads it when it starts: it applies after a restart of Den (den_restart_server).",
      "ap.det.setting_change.restart",
    );
  if (!kind.atAgentStart)
    return line("It applies at once.", "ap.det.setting_change.atOnce");
  return running.length
    ? line(
        `It applies when an agent next starts. To apply it now, stop and resume these running agents: ${running.join(", ")}.`,
        "ap.det.setting_change.atAgentStart",
        { agents: running.join(", ") },
      )
    : line(
        "It applies when an agent next starts. No agent is running now.",
        "ap.det.setting_change.atAgentStartNone",
      );
}

export function appliesNote(key: string, kind: AppliesKind, running: string[]) {
  const restart = kind.restart === "server";
  const restartAgents = kind.atAgentStart ? running : [];
  const applies = restart
    ? ("restart" as const)
    : kind.atAgentStart
      ? ("agent_start" as const)
      : ("at_once" as const);
  const note = restart
    ? `${key} is set. Den reads it when it starts: ask for den_restart_server to apply it.`
    : kind.atAgentStart
      ? `${key} is set. It applies when an agent next starts${restartAgents.length ? `; to apply it now, stop and resume these running agents: ${restartAgents.join(", ")}` : ""}.`
      : `${key} is set, and applies at once.`;
  return { restart, applies, restartAgents, note };
}

export function runningAgentsOf(stateDir: string): string[] {
  return listRecords(stateDir)
    .filter((r) => !r.stoppedAt && !r.endedAt && !r.restartFailed)
    .map((r) => r.id);
}
