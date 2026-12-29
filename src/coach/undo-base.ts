import * as fs from "fs";
import {
  blockOf,
  personaText,
  rebuilds,
  type PersonaText,
} from "./undo-text.js";
import type { ApplyUndo, Left, UndoDeps } from "./undo-types.js";

export function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, "utf-8");
  } catch {
    return null;
  }
}

const isModelApply = (id: string) => id.startsWith("subagent_opus:");

export const needsBase = (u: ApplyUndo, id: string): boolean =>
  id.startsWith("denials:") || isModelApply(id) || !!u.record?.added.length;

export function baseOf(
  u: ApplyUndo,
  id: string,
  deps: UndoDeps,
): PersonaText | null {
  const kept = u.before ?? u.seed;
  if (kept !== undefined) return personaText(kept);
  if (!needsBase(u, id) || u.after === null) return null;
  const source = deps.sourceOf?.(u.persona, u.workspace);
  const shipped = source ? readText(source) : null;
  return shipped === null
    ? null
    : rebuilt(personaText(shipped), personaText(u.after), u, id, deps);
}

function rebuilt(
  shipped: PersonaText,
  after: PersonaText,
  u: ApplyUndo,
  id: string,
  deps: UndoDeps,
): PersonaText | null {
  const same = after.body === shipped.body;
  if (!same && !rebuilds(shipped, after)) return null;
  const own = new Set([
    ...(deps.asksOf?.(id)?.rules ?? []),
    ...(u.record?.added ?? []),
  ]);
  const extra = after.allowed.filter((r) => !shipped.allowed.includes(r));
  if (extra.some((r) => !own.has(r))) return null;
  const setModel = after.model === "sonnet" && shipped.model !== "sonnet";
  if (isModelApply(id)) return setModel ? shipped : null;
  if (same && !extra.length) return null;
  return { ...shipped, model: after.model };
}

function coachModel(u: ApplyUndo, current: string | null): string | null {
  if (u.after === null || current === null) return null;
  const now = personaText(current).model;
  return now && now === personaText(u.after).model ? now : null;
}

export const isLost = (
  u: ApplyUndo,
  id: string,
  current: string | null,
  deps: UndoDeps,
): boolean =>
  needsBase(u, id) &&
  !baseOf(u, id, deps) &&
  (!isModelApply(id) || coachModel(u, current) !== null);

export function leftovers(
  u: ApplyUndo,
  id: string,
  current: string | null,
  deps: UndoDeps,
): Left {
  if (u.after === null || current === null) return { remove: [], change: [] };
  const after = personaText(u.after);
  const now = personaText(current);
  const model = isModelApply(id) ? coachModel(u, current) : null;
  const own = new Set([
    ...(deps.asksOf?.(id)?.rules ?? []),
    ...(u.record?.added ?? []),
  ]);
  const source = deps.sourceOf?.(u.persona, u.workspace);
  const text = source ? readText(source) : null;
  const shipped = text === null ? [] : personaText(text).allowed;
  const rules = now.allowed.filter(
    (r) => own.has(r) && after.allowed.includes(r) && !shipped.includes(r),
  );
  return {
    remove: [
      ...blockOf(after, id.split(":")[0]!)
        .split("\n")
        .filter((l) => l.trim()),
      ...rules.map((r) => `allowed_commands: ${r}`),
    ],
    change: model ? [`subagent_model: ${model}`] : [],
  };
}
