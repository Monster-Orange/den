import {
  refreshTerminalHost,
  terminalHostRefreshing,
} from "../agents/agent-upkeep.js";
import { busyAgentHolds, runningAgentIds } from "../agents/relaunch-cli.js";
import { workspaceRepoFolders } from "../agents/import-create-cli.js";
import type { AgentsResolved } from "../agents/deps-cli.js";
import { loginAgentOps } from "../approvals/login-agent-held.js";
import { readSessionsConfig } from "../shared/den-config.js";
import { hostRestartOp, type HostRestartOpDeps } from "./host-restart-held.js";

export function hostHeldOps(d: {
  web: () => AgentsResolved;
  personal: () => boolean;
  log: (line: string) => void;
  hold: NonNullable<HostRestartOpDeps["hold"]>;
}) {
  const login = loginAgentOps({
    workspaceExists: (ws) => d.web().workspaceExists(ws),
    repoDir: (ws, repo) => workspaceRepoFolders(d.web(), ws).get(repo) ?? null,
  });
  return {
    loginAgentInstall: login.install,
    loginAgentUninstall: login.uninstall,
    terminalHostRestart: hostRestartOp({
      refreshing: terminalHostRefreshing,
      personal: d.personal,
      turnsRunning: async () => {
        const web = d.web();
        return (
          (await busyAgentHolds(web, await runningAgentIds(web))).length > 0
        );
      },
      waitSeconds: () => {
        try {
          return readSessionsConfig().hostRestartWaitSeconds;
        } catch {
          return 900;
        }
      },
      start: (o) => refreshTerminalHost(d.web(), d.log, "held", o ?? {}),
      log: d.log,
      hold: d.hold,
    }),
  };
}
