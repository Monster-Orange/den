import type { AgentsResolved } from "../agents/deps-cli.js";
import { agentHasDraft, agentInputState, typeIntoAgent } from "../agents/input-cli.js";
import { resumeRefusal } from "../agents/rows-cli.js";
import { readRecord } from "../shared/agents/records.js";
import type { TypingDeps } from "./typing-route.js";

export const typingDeps = (d: AgentsResolved): TypingDeps => ({
  state: (agent) => agentInputState(d, agent),
  hasDraft: (agent) => agentHasDraft(d, agent),
  type: (agent, text, recordId) =>
    typeIntoAgent(d, agent, text, { onDraft: "refuse", ...(recordId ? { recordId } : {}) }),
  resumable: (agent) => {
    const rec = readRecord(d.stateDir(), agent);
    return rec ? resumeRefusal(rec) === null : false;
  },
  incarnation: (agent) => readRecord(d.stateDir(), agent)?.recordId,
});
