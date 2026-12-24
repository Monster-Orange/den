import * as os from "os";
import { agentRecord } from "../../agents/import-create-cli.js";
import { restartAgent } from "../../agents/lifecycle-cli.js";
import type { AgentsResolved } from "../../agents/deps-cli.js";
import { checkReadAllow, runReadAllow } from "../../agents/read-allow-held.js";
import {
  checkAgentSandboxSet,
  runAgentSandboxSet,
  writeSandboxNote,
  type SandboxSetDeps,
} from "../../shared/agents/sandbox-set.js";
import {
  readAgentsConfig,
  setUserAgentSandbox,
} from "../../shared/den-config.js";

export interface AgentHeldDeps {
  web: () => AgentsResolved;
  stateDir: () => string;
  log: (line: string, level: "warn") => void;
}

export function agentHeldOps(h: AgentHeldDeps) {
  const restart = (action: string) => (id: string, project: string) =>
    restartAgent(h.web(), id, project, "after-turn").catch((e) => {
      h.log(
        `  ⚠ ${action}: ${id} didn't restart: ${(e as Error).message}. Restart it from the Agents page`,
        "warn",
      );
    });
  const record = (id: string, project?: string) =>
    agentRecord(h.web(), id, project);
  const sandbox = (): SandboxSetDeps => ({
    record,
    agentsConfig: () => readAgentsConfig(),
    write: (id, on) => setUserAgentSandbox(id, on),
    note: (id, n) => writeSandboxNote(h.stateDir(), id, n),
    restart: restart("agent_sandbox_set"),
    now: () => new Date().toISOString(),
  });
  const read = () => ({
    stateDir: h.stateDir(),
    home: os.homedir(),
    record,
    restart: restart("agent_read_allow"),
    now: () => new Date().toISOString(),
  });
  type Who = { agent?: string; project?: string };
  return {
    agentSandbox: {
      check: (a: Record<string, unknown>, who?: Who) =>
        checkAgentSandboxSet(sandbox(), a, who),
      run: (a: Record<string, unknown>, asked?: { agent?: string }) =>
        runAgentSandboxSet(sandbox(), a, asked),
    },
    agentRead: {
      check: (a: Record<string, unknown>, who?: Who) =>
        checkReadAllow(read(), a, who),
      run: (a: Record<string, unknown>) => runReadAllow(read(), a),
    },
  };
}
