import * as fs from "fs";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { readRecord, writeRecord } from "../shared/agents/records.js";
import { readApplyLinks, updateApplyUndo } from "./applies.js";
import { baseOf, isLost, leftovers, needsBase, readText } from "./undo-base.js";
import {
  addedBlock,
  lastMarkedBlock,
  personaText,
  takeBack,
  type TakeBack,
} from "./undo-text.js";
import type {
  ApplyUndo,
  Asks,
  Left,
  UndoDeps,
  UndoStart,
} from "./undo-types.js";

export type { ApplyUndo, Asks, UndoDeps, UndoStart } from "./undo-types.js";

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
  leftovers?(u: ApplyUndo, id: string): Left;
  run(u: ApplyUndo, id?: string): boolean;
}

type FileOf = (persona: string, workspace: string) => string;

interface Ctx {
  stateDir: string;
  fileOf: FileOf;
  deps: UndoDeps;
}

interface Other {
  id: string;
  undo: ApplyUndo;
  sameFile: boolean;
  needs: Asks;
}

function others(ctx: Ctx, u: ApplyUndo, id: string): Other[] {
  const file = ctx.fileOf(u.persona, u.workspace);
  return Object.entries(readApplyLinks(ctx.stateDir)).flatMap(([other, l]) => {
    const o = l.undo;
    if (!o || other === id) return [];
    const asked =
      o.rules && o.relies ? null : (ctx.deps.asksOf?.(other) ?? null);
    return [
      {
        id: other,
        undo: o,
        sameFile: ctx.fileOf(o.persona, o.workspace) === file,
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

function ownChange(ctx: Ctx, u: ApplyUndo, id: string) {
  const base = baseOf(u, id, ctx.deps);
  const after = u.after === null ? null : personaText(u.after);
  const block = !after
    ? ""
    : base
      ? addedBlock(base, after)
      : needsBase(u, id)
        ? ""
        : lastMarkedBlock(after);
  const rules =
    base && after ? after.allowed.filter((r) => !base.allowed.includes(r)) : [];
  const model =
    base && after?.model && after.model !== base.model
      ? { from: base.model, to: after.model }
      : undefined;
  return { after, based: !!base, block, rules, model };
}

function planOf(ctx: Ctx, u: ApplyUndo, id: string) {
  const own = ownChange(ctx, u, id);
  const all = others(ctx, u, id);
  const passed = new Map<string, ApplyUndo>();
  const pass = (o: Other) => {
    const next = passed.get(o.id) ?? structuredClone(o.undo);
    passed.set(o.id, next);
    return next;
  };
  const drop: TakeBack = { blocks: [], rules: [], model: own.model };
  let shared = false;
  const share = (
    kind: "blocks" | "rules",
    value: string,
    wants: (needs: Asks) => boolean,
  ) => {
    const o = all.find((x) => x.sameFile && wants(x.needs));
    if (!o) return void drop[kind].push(value);
    shared = true;
    const next = pass(o);
    next.held ??= { blocks: [], rules: [] };
    next.held[kind].push(value);
  };
  const blocks = [...(u.held?.blocks ?? []), ...(own.block ? [own.block] : [])];
  for (const b of blocks)
    share("blocks", b, (n) => n.texts.some((t) => b.includes(t)));
  for (const r of new Set([...(u.held?.rules ?? []), ...own.rules]))
    share("rules", r, (n) => n.rules.includes(r));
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
  const relied = all.some(
    (x) =>
      x.sameFile &&
      (x.needs.texts.some((t) => own.after?.body.includes(t)) ||
        x.needs.rules.some((r) => own.after?.allowed.includes(r))),
  );
  return { own, drop, shared, relied, passed, unrecorded };
}

type Plan = ReturnType<typeof planOf>;

function restoreFile(ctx: Ctx, u: ApplyUndo, plan: Plan): boolean {
  const file = ctx.fileOf(u.persona, u.workspace);
  const current = readText(file);
  const { own, drop, shared } = plan;
  const held = !!u.held?.blocks.length || !!u.held?.rules.length;
  const inUse = u.before === null && !own.based && plan.relied;
  if (current === u.after && !held && !inUse && (!shared || !own.based)) {
    if (u.before === null) fs.rmSync(file, { force: true });
    else writeFileAtomic(file, u.before);
    return true;
  }
  const known = !!(own.block || own.rules.length || own.model || held);
  if (current === null || (!known && u.before !== u.after)) return false;
  const next = takeBack(current, drop);
  if (next === null) return false;
  if (drop.blocks.length || drop.rules.length || drop.model)
    writeFileAtomic(file, next);
  return true;
}

function runUndo(ctx: Ctx, u: ApplyUndo, id: string): boolean {
  const plan = planOf(ctx, u, id);
  if (!restoreFile(ctx, u, plan)) return false;
  const rec = plan.unrecorded.length
    ? readRecord(ctx.stateDir, u.record!.agent)
    : null;
  if (rec?.allow)
    writeRecord(ctx.stateDir, {
      ...rec,
      allow: rec.allow.filter((r) => !plan.unrecorded.includes(r)),
    });
  for (const [other, next] of plan.passed)
    updateApplyUndo(ctx.stateDir, other, next);
  return true;
}

export function coachUndo(
  stateDir: string,
  fileOf: FileOf,
  deps: UndoDeps = {},
): CoachUndo {
  const ctx = { stateDir, fileOf, deps };
  return {
    lost: (u, id = "") =>
      isLost(u, id, readText(fileOf(u.persona, u.workspace)), deps),
    leftovers: (u, id) =>
      leftovers(u, id, readText(fileOf(u.persona, u.workspace)), deps),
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
    stands: (u) => readText(fileOf(u.persona, u.workspace)) === u.after,
    run: (u, id = "") => runUndo(ctx, u, id),
  };
}
