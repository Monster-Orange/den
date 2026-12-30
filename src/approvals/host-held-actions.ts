import { heldOpAction, type HeldOp } from "./held-op.js";

export interface HostHeldDeps {
  terminalHostRestart?: HeldOp;
  loginAgentInstall?: HeldOp;
  loginAgentUninstall?: HeldOp;
}

export const HOST_HELD_ACTIONS = [
  "host_restart",
  "host_login_agent_install",
  "host_login_agent_uninstall",
] as const;

export const hostHeldActions = (d: HostHeldDeps) => ({
  host_restart: heldOpAction(
    d.terminalHostRestart,
    "this Den can't restart its terminal host here",
  ),
  host_login_agent_install: heldOpAction(
    d.loginAgentInstall,
    "this Den can't install login agents here",
  ),
  host_login_agent_uninstall: heldOpAction(
    d.loginAgentUninstall,
    "this Den can't remove login agents here",
  ),
});
