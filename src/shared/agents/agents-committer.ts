import {
  agentGitIdentity,
  agentKeyInForce,
  type AgentGitIdentity,
} from "./git-signing.js";
import { readAgentsConfig } from "../den-config.js";
import { getStateDir } from "../paths.js";

export interface AgentsCommitter extends AgentGitIdentity {
  signingKey?: string;
}

export function agentsCommitter(
  read = () => readAgentsConfig().git,
  stateDir?: string,
): AgentsCommitter {
  try {
    const git = read();
    const key = agentKeyInForce(git, stateDir ?? getStateDir())?.signingKey;
    return { ...agentGitIdentity(git), ...(key ? { signingKey: key } : {}) };
  } catch {
    return agentGitIdentity(undefined);
  }
}
