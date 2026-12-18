import {
  hubGrantAllowed,
  pinnedHubPersona,
  textGrantOf,
} from "./hub-personas.js";
import type { Persona } from "./personas.js";
import { listRecords } from "./records.js";

export interface TextVersionCfg {
  skillPacks?: { hub?: unknown[] };
}

export const asksFirst = (cfg?: TextVersionCfg): boolean =>
  (cfg?.skillPacks?.hub?.[1] as { new_text_versions?: unknown } | null)
    ?.new_text_versions === "ask";

export interface TextWait {
  version: number;
  on: number;
  agents: string[];
  added: string;
}

const linesOf = (p: Persona) =>
  p.prompt
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

export function textWait(
  stateDir: string,
  cfg: TextVersionCfg | undefined,
  now: Persona,
): TextWait | null {
  if (!asksFirst(cfg) || hubGrantAllowed(stateDir, textGrantOf(now)))
    return null;
  const held = listRecords(stateDir).flatMap((rec) => {
    if (rec.persona !== now.id || !rec.personaPin || !rec.personaHash)
      return [];
    if (rec.personaHubTag && rec.personaHubTag !== now.hubTag) return [];
    const kept = pinnedHubPersona(
      stateDir,
      rec.persona,
      rec.personaPin,
      rec.personaHash,
      rec.personaHubTag,
    );
    return kept && kept.hash !== now.hash
      ? [{ id: rec.id, pin: rec.personaPin, kept }]
      : [];
  });
  if (!held.length) return null;
  const oldest = held.reduce((a, b) => (b.pin < a.pin ? b : a));
  const had = new Set(linesOf(oldest.kept));
  return {
    version: Number(now.personaVersion),
    on: oldest.pin,
    agents: held.map((h) => h.id).sort(),
    added: [...linesOf(now).filter((l) => !had.has(l))].join(" ").slice(0, 200),
  };
}
