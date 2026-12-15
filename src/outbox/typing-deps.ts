import type { AgentsResolved } from "../agents/deps-cli.js";
import { agentHasDraft, agentInputState, typeIntoAgent } from "../agents/input-cli.js";
import type { TypingDeps } from "./typing-route.js";

export const typingDeps = (d: AgentsResolved): TypingDeps => ({
  state: (agent) => agentInputState(d, agent),
  hasDraft: (agent) => agentHasDraft(d, agent),
  type: (agent, text) => typeIntoAgent(d, agent, text, { onDraft: "refuse" }),
});
