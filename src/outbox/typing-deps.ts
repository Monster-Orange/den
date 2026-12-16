import type { AgentsResolved } from "../agents/deps-cli.js";
import { agentHasDraft, agentInputState, agentScreenText, typeIntoAgent } from "../agents/input-cli.js";
import { resumeRefusal } from "../agents/rows-cli.js";
import { readRecord } from "../shared/agents/records.js";
import { waitingOnPersonKind } from "./waiting-on-person.js";
import type { TypingDeps } from "./typing-route.js";

export const typingDeps = (d: AgentsResolved): TypingDeps => ({
  state: (agent) => agentInputState(d, agent),
  hasDraft: (agent) => agentHasDraft(d, agent),
  waitingOnPerson: async (agent) => {
    const rec = readRecord(d.stateDir(), agent);
    const screen = rec ? await agentScreenText(d, rec) : "";
    return rec ? waitingOnPersonKind(rec.runtime, screen) : null;
  },
  type: (agent, text, recordId) =>
    typeIntoAgent(d, agent, text, { onDraft: "refuse", ...(recordId ? { recordId } : {}) }),
  resumable: (agent) => {
    const rec = readRecord(d.stateDir(), agent);
    return rec ? resumeRefusal(rec) === null : false;
  },
  incarnation: (agent) => readRecord(d.stateDir(), agent)?.recordId,
});
