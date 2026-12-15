import { agentKeyInForce } from "./git-signing.js";
import { readAgentsConfig } from "../den-config.js";
import { getStateDir } from "../paths.js";

export interface AgentsCommitter {
  name?: string;
  email?: string;
  signingKey?: string;
}

export function agentsCommitter(
  read = () => readAgentsConfig().git,
  stateDir?: string,
): AgentsCommitter {
  try {
    const git = read();
    const key = agentKeyInForce(git, stateDir ?? getStateDir())?.signingKey;
    return {
      ...(git?.name ? { name: git.name } : {}),
      ...(git?.email ? { email: git.email } : {}),
      ...(key ? { signingKey: key } : {}),
    };
  } catch {
    return {};
  }
}
