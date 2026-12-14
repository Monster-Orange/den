import { INTENT_RANK } from "../shared/agents/permissions.js";
import type { Persona } from "../shared/agents/personas.js";
import type { AgentRecord } from "../shared/agents/records.js";
import { getRuntime, type Runtime } from "../shared/agents/runtime.js";
import type { AgentsResolved } from "./agent-ops.js";
import { agentRecord } from "./import-create-cli.js";
import { effectiveMode } from "./permission-modes.js";
import { pinnedPersona } from "./persona-pin.js";
import { agentDetails, personaLookup, type AgentDetails } from "./rows-cli.js";

export type AgentPermissionFrom = "hub_default" | "local" | "hub_strict";

export interface AgentHubPermissions {
  mode?: { value: string; from: AgentPermissionFrom; hubAsked?: string };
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
  if (!fromPersona) {
    const hubs = p.hubLock?.mode;
    const more = hubs && INTENT_RANK[hubs] > INTENT_RANK[eff.mode];
    return {
      value: eff.mode,
      from: "local",
      ...(more ? { hubAsked: hubs } : {}),
    };
  }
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

function hubPermissionsOf(
  d: AgentsResolved,
  rec: AgentRecord,
): AgentHubPermissions | undefined {
  const rt = getRuntime(rec.runtime);
  const p = pinnedPersona(d.stateDir(), rec) ?? personaLookup(d)(rec);
  if (!rt || !p || p.origin !== "hub") return undefined;
  const mode = modeOf(d, rec, p, rt);
  return { ...(mode ? { mode } : {}), commands: commandsOf(rec, p) };
}

export async function agentDetailsWithSources(
  d: AgentsResolved,
  id: string,
  ws?: string,
): Promise<AgentDetails & { hubPermissions?: AgentHubPermissions }> {
  const details = await agentDetails(d, id, ws);
  const hubPermissions = hubPermissionsOf(d, agentRecord(d, id, ws));
  return { ...details, ...(hubPermissions ? { hubPermissions } : {}) };
}
