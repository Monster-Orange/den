import type { AgentsResolved } from "../agents/deps-cli.js";
import { agentHasDraft, agentInputState, serverAgentInputState, typeIntoAgent } from "../agents/input-cli.js";
import { resumeRefusal } from "../agents/rows-cli.js";
import { runtimeGone } from "../agents/runtime-gone.js";
import { sessionOf } from "../agents/start-cli.js";
import {
  cannotResumeWords,
  runtimeName,
} from "../shared/agents/cannot-resume.js";
import type { AgentRecord } from "../shared/agents/records.js";
import { readRecord } from "../shared/agents/records.js";
import { SERVER_AGENT_ID } from "../shared/agents/server-agent.js";
import { waitingOnPersonKind } from "./waiting-on-person.js";
import type { TypingDeps } from "./typing-route.js";

export const agentScreenText = async (d: AgentsResolved, rec: AgentRecord): Promise<string> => {
  try {
    const c = await d.connectExisting();
    if (!c) return "";
    try {
      const s = sessionOf(await c.list(), rec);
      if (!s || s.exited) return "";
      return (await c.scrollback(s.ref.id, 16 * 1024)).toString("utf-8");
    } finally {
      c.close();
    }
  } catch {
    return "";
  }
};

export const inputStateOf = (d: AgentsResolved, agent: string) =>
  agent === SERVER_AGENT_ID ? serverAgentInputState(d) : agentInputState(d, agent);

export const typingDeps = (d: AgentsResolved): TypingDeps => ({
  state: (agent) => inputStateOf(d, agent),
  hasDraft: (agent) => agentHasDraft(d, agent),
  waitingOnPerson: async (agent) => {
    const rec = readRecord(d.stateDir(), agent);
    const screen = rec ? await agentScreenText(d, rec) : "";
    return rec ? waitingOnPersonKind(rec.runtime, screen) : null;
  },
  type: async (agent, text, recordId, deliveryId) => {
    let gaveUp = false;
    const typed = await typeIntoAgent(d, agent, text, {
      onDraft: "refuse",
      onGaveUp: () => void (gaveUp = true),
      ...(recordId ? { recordId } : {}),
      ...(deliveryId ? { deliveryId } : {}),
    });
    return gaveUp ? "gave-up" : typed;
  },
  resumable: async (agent) => {
    const rec = readRecord(d.stateDir(), agent);
    return rec
      ? !(await runtimeGone(d, agent)) && resumeRefusal(rec) === null
      : false;
  },
  cannotResume: async (agent) => {
    const rec = readRecord(d.stateDir(), agent);
    return rec && (await runtimeGone(d, agent))
      ? cannotResumeWords(runtimeName(rec))
      : undefined;
  },
  incarnation: (agent) => readRecord(d.stateDir(), agent)?.recordId,
});
