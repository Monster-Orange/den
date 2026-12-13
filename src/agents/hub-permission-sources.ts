import type { Persona } from "../shared/agents/personas.js";
import type { AgentRecord } from "../shared/agents/records.js";
import type { Runtime } from "../shared/agents/runtime.js";
import type { AgentsResolved } from "./agent-ops.js";
import { personaFor } from "./persona-pin.js";
import { personas } from "./personas-cli.js";
import { effectiveMode } from "./relaunch-cli.js";
import { agentsConfig } from "./rows-cli.js";

export type AgentPermissionFrom = "hub_default" | "local" | "hub_strict";

export interface AgentHubPermissions {
  mode?: { value: string; from: AgentPermissionFrom };
  commands: { value: string[]; from: AgentPermissionFrom };
}

function modeOf(
  d: AgentsResolved,
  rec: AgentRecord,
  p: Persona,
  rt: Runtime,
): AgentHubPermissions["mode"] {
  const eff = effectiveMode(d, rec, p, rt);
  if (!eff?.mode) return undefined;
  const fromPersona = eff.source === "persona" || eff.source === "default";
  if (!fromPersona) return { value: eff.mode, from: "local" };
  if (p.hubLock?.mode) return { value: eff.mode, from: "hub_strict" };
  const from = p.permissionFrom === "override" ? "local" : "hub_default";
  return { value: eff.mode, from };
}

function commandsOf(
  rec: AgentRecord,
  p: Persona,
): AgentHubPermissions["commands"] {
  if (p.hubLock?.commands)
    return { value: p.allowedCommands, from: "hub_strict" };
  if (rec.allow) return { value: rec.allow, from: "local" };
  const from = p.commandsFrom === "override" ? "local" : "hub_default";
  return { value: p.allowedCommands, from };
}

export function agentHubPermissions(
  d: AgentsResolved,
  rec: AgentRecord,
  rt: Runtime | undefined,
): AgentHubPermissions | undefined {
  if (!rt) return undefined;
  const all = personas(d, agentsConfig(d), rec.workspace);
  const p = personaFor(d, rec, all);
  if (!p || p.origin !== "hub") return undefined;
  const mode = modeOf(d, rec, p, rt);
  return { ...(mode ? { mode } : {}), commands: commandsOf(rec, p) };
}
