import * as fs from "fs";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { readRecord, writeRecord } from "../shared/agents/records.js";

export interface UndoStart {
  persona: string;
  workspace: string;
  before: string | null;
}

export interface ApplyUndo extends UndoStart {
  after: string | null;
  record?: { agent: string; added: string[] };
}

export interface CoachUndo {
  start(persona: string, workspace: string): UndoStart;
  finish(start: UndoStart, agent: string, rules: string[]): ApplyUndo;
  stands(u: ApplyUndo): boolean;
  run(u: ApplyUndo): boolean;
}

function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, "utf-8");
  } catch {
    return null;
  }
}

export function coachUndo(
  stateDir: string,
  fileOf: (persona: string, workspace: string) => string,
): CoachUndo {
  const stands = (u: ApplyUndo) =>
    readText(fileOf(u.persona, u.workspace)) === u.after;
  return {
    start: (persona, workspace) => ({
      persona,
      workspace,
      before: readText(fileOf(persona, workspace)),
    }),
    finish: (start, agent, rules) => {
      const after = readText(fileOf(start.persona, start.workspace));
      const rec = readRecord(stateDir, agent);
      if (!rec?.allow || rec.persona !== start.persona)
        return { ...start, after };
      const added = rules.filter((r) => !rec.allow!.includes(r));
      if (!added.length) return { ...start, after };
      writeRecord(stateDir, { ...rec, allow: [...rec.allow, ...added] });
      return { ...start, after, record: { agent, added } };
    },
    stands,
    run: (u) => {
      if (!stands(u)) return false;
      const file = fileOf(u.persona, u.workspace);
      if (u.before === null) fs.rmSync(file, { force: true });
      else writeFileAtomic(file, u.before);
      const rec = u.record ? readRecord(stateDir, u.record.agent) : null;
      if (rec?.allow)
        writeRecord(stateDir, {
          ...rec,
          allow: rec.allow.filter((r) => !u.record!.added.includes(r)),
        });
      return true;
    },
  };
}
