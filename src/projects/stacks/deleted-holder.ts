import * as fs from "fs";
import * as path from "path";
import { goneEverywhere, listedProjects } from "./old-projects.js";
import {
  heldBy,
  onlyCandidate,
  planDown,
  type Leaving,
  type TakeoverTarget,
} from "./takeover.js";

function startersOf(t: TakeoverTarget, project: string): string[] {
  const file = path.join(t.edge.stateDir, "stacks", project, "owners.json");
  try {
    const { workspaces } = JSON.parse(fs.readFileSync(file, "utf-8")) as {
      workspaces: string[];
    };
    return workspaces.filter((w) => typeof w === "string");
  } catch {
    return [];
  }
}

export function deletedHolder(t: TakeoverTarget): Leaving | null {
  const held = heldBy(t);
  const listed = held && listedProjects();
  if (!held || !listed || !onlyCandidate(t, listed)) return null;
  if (!goneEverywhere(startersOf(t, held.project), listed)) return null;
  return planDown(t, held.namespace);
}

export function withStopped(
  leaving: Leaving | null,
  stack: string,
  rest: () => void,
): void {
  try {
    rest();
  } catch (e) {
    if (leaving && e instanceof Error)
      e.message += `\nThe old stack of "${leaving.namespace}" is stopped and its data is kept. Run \`stack up ${stack}\` again once this is fixed.`;
    throw e;
  }
}
