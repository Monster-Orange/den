import type { PermissionIntent } from "../shared/agents/permissions.js";
import type { Persona } from "../shared/agents/personas.js";
import type { AgentRecord } from "../shared/agents/records.js";
import { strictLocked } from "./permission-modes.js";

export function refuseStrictMode(p: Persona | undefined): void {
  if (p?.hubLock?.mode) throw strictLocked("agents permission", p.id);
}

export function chosenMode(
  rec: AgentRecord,
  intent: PermissionIntent | null,
): AgentRecord {
  const rest = (rec.overrides ?? []).filter((o) => o !== "permission");
  const next: AgentRecord = { ...rec };
  if (intent) {
    next.permission = intent;
    next.overrides = [...rest, "permission"];
  } else if (rest.length) next.overrides = rest;
  else delete next.overrides;
  const ran = rec.startedIn ?? rec.permission;
  if (!rec.stoppedAt && ran && ran !== next.permission) next.startedIn = ran;
  else delete next.startedIn;
  return next;
}
