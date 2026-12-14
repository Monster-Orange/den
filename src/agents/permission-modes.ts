import {
  resolveMode,
  type EffectiveMode,
} from "../shared/agents/effective-mode.js";
import { pinnedMode } from "../shared/agents/hub-persona-policy.js";
import {
  checkIntent,
  type PermissionIntent,
} from "../shared/agents/permissions.js";
import type { Persona } from "../shared/agents/personas.js";
import type { AgentRecord } from "../shared/agents/records.js";
import type { Runtime } from "../shared/agents/runtime.js";
import { workspacePermissionKey } from "../projects/environment-manager/workspaces.js";
import { AgentError, usage } from "./agent-error.js";

export interface PermissionSettings {
  workspacePermission: (ws: string) => unknown;
  installPermission: () => unknown;
}

export const strictLocked = (where: string, persona: string) =>
  new AgentError(
    `${where}: ${persona} is strict in Hub: Den can't change its mode or commands. Admins change it in Hub under Settings › Company › Personas.`,
    { status: 409, code: "strict_locked" },
  );

export function workspacePermissionOf(
  d: PermissionSettings,
  ws: string,
): PermissionIntent | undefined {
  const v = d.workspacePermission(ws);
  if (v === undefined || v === null) return undefined;
  try {
    return checkIntent(v, workspacePermissionKey(ws));
  } catch (e) {
    throw usage(`agents start: ${(e as Error).message}`);
  }
}

export function installPermissionOf(
  d: PermissionSettings,
): PermissionIntent | undefined {
  const v = d.installPermission();
  if (v === undefined || v === null) return undefined;
  try {
    return checkIntent(v, "agents.default_mode");
  } catch (e) {
    throw usage(`agents start: ${(e as Error).message}`);
  }
}

export function followedPermissionOf(
  d: PermissionSettings,
  ws: string,
): PermissionIntent | undefined {
  return workspacePermissionOf(d, ws) ?? installPermissionOf(d);
}

function pinned(persona: Persona | undefined, local: EffectiveMode) {
  const lock = persona?.hubLock;
  return lock?.mode ? pinnedMode({ ...lock, mode: lock.mode }, local) : local;
}

export function startMode(
  persona: Persona,
  project: PermissionIntent | undefined,
): PermissionIntent | undefined {
  const local = resolveMode({ project, persona: persona.permissionMode });
  return pinned(persona, local).mode;
}

export function ownModeOf(rec: AgentRecord): PermissionIntent | undefined {
  return rec.permission && rec.overrides?.includes("permission")
    ? rec.permission
    : undefined;
}

export function effectiveMode(
  d: PermissionSettings,
  rec: AgentRecord,
  persona: Persona | undefined,
  rt: Runtime,
  opts: { ignoreOwn?: boolean } = {},
): EffectiveMode | undefined {
  if (!rt.permissions) return undefined;
  const skip = opts.ignoreOwn || persona?.hubLock?.mode;
  const own = skip ? undefined : ownModeOf(rec);
  if (own) return resolveMode({ own });
  const project = workspacePermissionOf(d, rec.workspace);
  return pinned(
    persona,
    resolveMode({
      project,
      install: project ? undefined : installPermissionOf(d),
      persona: persona?.permissionMode,
    }),
  );
}
