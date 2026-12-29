import * as path from "path";
import { personaDetail, personaUnderLocal } from "../agents/personas-cli.js";
import { localPersonasDir } from "../shared/agents/persona-store.js";
import { getStateDir } from "../shared/paths.js";
import { coachTexts } from "./findings.js";
import { readCoachReport } from "./store.js";
import { coachUndo, type CoachUndo } from "./undo.js";

type Agents = () => Parameters<typeof personaDetail>[0];

export function personaUndo(
  agents: Agents,
  projectExists: (ws: string) => boolean,
): CoachUndo {
  const project = (ws: string) => (projectExists(ws) ? ws : undefined);

  const fileOf = (persona: string, ws: string): string => {
    try {
      const p = personaDetail(agents(), persona, project(ws));
      if (p.origin === "project") return p.source;
    } catch {
      /* empty */
    }
    return path.join(localPersonasDir(getStateDir()), `${persona}.md`);
  };

  const sourceOf = (persona: string, ws: string): string | null => {
    try {
      return personaUnderLocal(agents(), persona, project(ws));
    } catch {
      return null;
    }
  };

  return coachUndo(getStateDir(), fileOf, {
    sourceOf,
    asksOf: (id) => {
      const f = readCoachReport(getStateDir())?.findings?.find(
        (x) => x.id === id,
      );
      return f
        ? {
            rules: (f.refused ?? []).flatMap((r) => r.rule ?? []),
            texts: coachTexts(f),
          }
        : null;
    },
  });
}
