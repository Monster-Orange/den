import * as fs from "fs";
import { personaText, rebuilds, type PersonaText } from "./undo-text.js";
import type { ApplyUndo, UndoDeps } from "./undo-types.js";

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
