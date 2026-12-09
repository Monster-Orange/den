import { randomUUID } from "crypto";
import type { WorkspaceConfig } from "../shared/types/index.js";

type Services = WorkspaceConfig["services"];

const KEPT = 20;
const removed = new Map<
  string,
  { workspace: string; before: Services; keys: string[] }
>();

export function keepRemoved(
  workspace: string,
  before: Services,
  after: Services,
): string | undefined {
  const keys = Object.keys(before).filter((k) => !(k in after));
  if (!keys.length) return undefined;
  const token = randomUUID();
  removed.set(token, { workspace, before, keys });
  for (const old of removed.keys()) {
    if (removed.size <= KEPT) break;
    removed.delete(old);
  }
  return token;
}

export function restoreRemoved(
  token: string,
  workspace: string,
  now: Services,
): Services | null {
  const kept = removed.get(token);
  if (!kept || kept.workspace !== workspace) return null;
  if (kept.keys.some((k) => k in now)) return null;
  removed.delete(token);
  const out: Services = {};
  for (const k of Object.keys(kept.before))
    if (k in now) out[k] = now[k]!;
    else if (kept.keys.includes(k)) out[k] = kept.before[k]!;
  return { ...out, ...now };
}
