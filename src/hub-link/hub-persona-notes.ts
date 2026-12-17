import { NotificationStore } from "../notifications/notifications.js";
import { hubPersonaId, hubTagOf } from "../shared/agents/hub-personas.js";
import { listRecords } from "../shared/agents/records.js";
import type { HubPersonasSync } from "./hub-personas.js";

export function noteUnapproved(stateDir: string, got: HubPersonasSync): void {
  if (got.state !== "ok" || !got.unapproved) return;
  const agents = listRecords(stateDir);
  for (const p of got.unapproved) {
    const persona = hubPersonaId(p.slug);
    const tag = hubTagOf(p.id);
    const used = agents.some(
      (a) =>
        a.persona === persona && (!a.personaHubTag || a.personaHubTag === tag),
    );
    if (!used) continue;
    new NotificationStore(stateDir).post({
      kind: "service",
      subject: `persona:${persona}`,
      scope: "den",
      text: `${p.name} has no approved version in your company right now. Agents using it keep the version they have.`,
      msg: { key: "bell.m.personaUnapproved", vars: { name: p.name } },
    });
  }
}
