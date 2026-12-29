import * as fs from "fs";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { readRecord, writeRecord } from "../shared/agents/records.js";
import { readApplyLinks, updateApplyUndo } from "./applies.js";
import {
  addedBlock,
  lastMarkedBlock,
  personaText,
  rebuilds,
  takeBack,
  type TakeBack,
} from "./undo-text.js";

export interface UndoStart {
  persona: string;
  workspace: string;
  before: string | null;
  seed?: string;
}

export interface ApplyUndo extends UndoStart {
  after: string | null;
  record?: { agent: string; added: string[] };
  agent?: string;
  rules?: string[];
  relies?: string[];
  held?: { blocks: string[]; rules: string[] };
}

export interface Asks {
  rules: string[];
  texts: string[];
}

export interface CoachUndo {
  start(persona: string, workspace: string): UndoStart;
  finish(
    start: UndoStart,
    agent: string,
    rules: string[],
    relies?: string[],
  ): ApplyUndo;
  stands(u: ApplyUndo): boolean;
  lost?(u: ApplyUndo, id?: string): boolean;
  run(u: ApplyUndo, id?: string): boolean;
}

export interface UndoDeps {
  sourceOf?: (persona: string, workspace: string) => string | null;
  asksOf?: (finding: string) => Asks | null;
}

function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, "utf-8");
  } catch {
    return null;
  }
}

interface Other {
  id: string;
  undo: ApplyUndo;
  sameFile: boolean;
  needs: Asks;
}

export function coachUndo(
  stateDir: string,
  fileOf: (persona: string, workspace: string) => string,
  deps: UndoDeps = {},
): CoachUndo {
  const stands = (u: ApplyUndo) =>
    readText(fileOf(u.persona, u.workspace)) === u.after;

  function others(u: ApplyUndo, id: string): Other[] {
    const file = fileOf(u.persona, u.workspace);
    return Object.entries(readApplyLinks(stateDir)).flatMap(([other, l]) => {
      const o = l.undo;
      if (!o || other === id) return [];
      const asked = o.rules && o.relies ? null : (deps.asksOf?.(other) ?? null);
      return [
        {
          id: other,
          undo: o,
          sameFile: fileOf(o.persona, o.workspace) === file,
          needs: {
            rules: o.rules ?? [
              ...(o.record?.added ?? []),
              ...(asked?.rules ?? []),
            ],
            texts: o.relies ?? asked?.texts ?? [],
          },
        },
      ];
    });
  }

  const needsBase = (u: ApplyUndo, id: string) =>
    /^(denials|subagent_opus):/.test(id) || !!u.record?.added.length;

  function baseOf(u: ApplyUndo, id: string): string | undefined {
    const kept = u.before ?? u.seed;
    if (kept !== undefined) return kept;
    if (!needsBase(u, id) || u.after === null) return undefined;
    const source = deps.sourceOf?.(u.persona, u.workspace);
    const shipped = source ? readText(source) : null;
    return shipped !== null &&
      rebuilds(personaText(shipped), personaText(u.after))
      ? shipped
      : undefined;
  }

  return {
    lost: (u, id = "") => needsBase(u, id) && baseOf(u, id) === undefined,
    start: (persona, workspace) => {
      const before = readText(fileOf(persona, workspace));
      const source =
        before === null ? deps.sourceOf?.(persona, workspace) : null;
      const seed = source ? readText(source) : null;
      return {
        persona,
        workspace,
        before,
        ...(seed === null ? {} : { seed }),
      };
    },
    finish: (start, agent, rules, relies = []) => {
      const after = readText(fileOf(start.persona, start.workspace));
      const done = { ...start, after, agent, rules, relies };
      const rec = readRecord(stateDir, agent);
      if (!rec?.allow || rec.persona !== start.persona) return done;
      const added = rules.filter((r) => !rec.allow!.includes(r));
      if (!added.length) return done;
      writeRecord(stateDir, { ...rec, allow: [...rec.allow, ...added] });
      return { ...done, record: { agent, added } };
    },
    stands,
    run: (u, id = "") => {
      const file = fileOf(u.persona, u.workspace);
      const current = readText(file);
      const all = others(u, id);
      const passed = new Map<string, ApplyUndo>();
      const pass = (o: Other) => {
        const next = passed.get(o.id) ?? structuredClone(o.undo);
        passed.set(o.id, next);
        return next;
      };

      const text = baseOf(u, id);
      const base = text === undefined ? null : personaText(text);
      const after = u.after === null ? null : personaText(u.after);
      const block = !after
        ? ""
        : base
          ? addedBlock(base, after)
          : needsBase(u, id)
            ? ""
            : lastMarkedBlock(after);
      const rules =
        base && after
          ? after.allowed.filter((r) => !base.allowed.includes(r))
          : [];
      const model =
        base && after?.model && after.model !== base.model
          ? { from: base.model, to: after.model }
          : undefined;

      const drop: TakeBack = { blocks: [], rules: [], model };
      let shared = false;
      for (const b of [...(u.held?.blocks ?? []), ...(block ? [block] : [])]) {
        const o = all.find(
          (x) => x.sameFile && x.needs.texts.some((n) => b.includes(n)),
        );
        if (!o) drop.blocks.push(b);
        else {
          shared = true;
          const next = pass(o);
          next.held ??= { blocks: [], rules: [] };
          next.held.blocks.push(b);
        }
      }
      for (const r of new Set([...(u.held?.rules ?? []), ...rules])) {
        const o = all.find((x) => x.sameFile && x.needs.rules.includes(r));
        if (!o) drop.rules.push(r);
        else {
          shared = true;
          const next = pass(o);
          next.held ??= { blocks: [], rules: [] };
          next.held.rules.push(r);
        }
      }
      const unrecorded: string[] = [];
      for (const r of u.record?.added ?? []) {
        const o = all.find(
          (x) =>
            (x.undo.agent ?? x.undo.record?.agent) === u.record!.agent &&
            x.needs.rules.includes(r),
        );
        if (!o) unrecorded.push(r);
        else {
          const next = pass(o);
          next.record ??= { agent: u.record!.agent, added: [] };
          next.record.added.push(r);
        }
      }

      const held = !!u.held?.blocks.length || !!u.held?.rules.length;
      if (current === u.after && !held && (!shared || !base)) {
        if (u.before === null) fs.rmSync(file, { force: true });
        else writeFileAtomic(file, u.before);
      } else {
        const known = !!(block || rules.length || model || held);
        if (current === null || (!known && u.before !== u.after)) return false;
        const next = takeBack(current, drop);
        if (next === null) return false;
        if (drop.blocks.length || drop.rules.length || drop.model)
          writeFileAtomic(file, next);
      }
      const rec = unrecorded.length
        ? readRecord(stateDir, u.record!.agent)
        : null;
      if (rec?.allow)
        writeRecord(stateDir, {
          ...rec,
          allow: rec.allow.filter((r) => !unrecorded.includes(r)),
        });
      for (const [other, next] of passed)
        updateApplyUndo(stateDir, other, next);
      return true;
    },
  };
}
