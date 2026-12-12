import type { AgentRecord } from "../shared/agents/records.js";
import type { ResolvedAgentsConfig } from "../shared/den-config.js";
import type { Persona } from "../shared/agents/personas.js";
import type { Runtime } from "../shared/agents/runtime.js";
import { peerSessionName } from "../shared/agents/session-name.js";
import { type AgentsResolved, agentHub } from "./deps-cli.js";
import {
  allowedFor,
  launchInput,
  launchModel,
  launchOrThrow,
  runtimeFor,
} from "./start-cli.js";
import { availableOrRefuse, personas } from "./personas-cli.js";
import { personaFor } from "./persona-pin.js";
import { agentsConfig } from "./rows-cli.js";
import { permissionNow } from "./relaunch-cli.js";

export async function resumeLaunchAt(
  d: AgentsResolved,
  cfg: ResolvedAgentsConfig,
  rec: AgentRecord,
  persona: Persona,
  rt: Runtime,
  bin: string,
  grants: string[],
) {
  const permission = permissionNow(d, rec, persona, rt);
  const input = launchInput(
    d,
    cfg,
    persona,
    rec.workspace,
    rec.id,
    launchModel(rec.model, rec.version),
    bin,
    grants,
    {
      ...(permission ? { permission } : {}),
      ...(rt.permissions
        ? {
            allow: allowedFor(d, persona, rec.allow ?? persona.allowedCommands),
          }
        : {}),
    },
    rt.id,
  );
  const hub = await agentHub(d, rec.workspace);
  const at = {
    ...input,
    ...(hub ? { mcp: { ...input.mcp, hub } } : {}),
    sessionLabel: peerSessionName(d.cli, rec.workspace, rec),
    worktree: rec.cwd,
    ...(rec.resumeToken ? { resumeToken: rec.resumeToken } : {}),
  };
  return { input, at, permission };
}

export async function preflightResume(
  d: AgentsResolved,
  rec: AgentRecord,
  grants: string[],
): Promise<void> {
  const cfg = agentsConfig(d);
  const rt = runtimeFor(rec.runtime);
  const persona = personaFor(d, rec, personas(d, cfg, rec.workspace));
  if (!persona) return;
  let at;
  try {
    const det = await availableOrRefuse(d, rt, rec.workspace);
    ({ at } = await resumeLaunchAt(d, cfg, rec, persona, rt, det.path, grants));
  } catch {
    return;
  }
  launchOrThrow(() => rt.resume?.(at) ?? rt.launch(at));
}
