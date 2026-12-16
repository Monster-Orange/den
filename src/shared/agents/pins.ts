import { readUserConfig, writeUserConfig, type UserConfig } from "../den-config.js";
import { parseAgentOrder, placeInOrder } from "./order.js";

type Key = "pins" | "mine";

function listIn(user: UserConfig, key: Key): string[] {
  const v = (user.agents as Record<string, unknown> | undefined)?.[key];
  return parseAgentOrder(v);
}

function withList(
  user: UserConfig,
  key: Key,
  ids: readonly unknown[],
): UserConfig {
  const agents = { ...((user.agents ?? {}) as Record<string, unknown>) };
  const list = parseAgentOrder(ids);
  if (list.length) agents[key] = list;
  else delete agents[key];
  const next: UserConfig = { ...user };
  if (Object.keys(agents).length) next.agents = agents as UserConfig["agents"];
  else delete next.agents;
  return next;
}

export const agentPinsIn = (user: UserConfig): string[] =>
  listIn(user, "pins");
export const agentMineIn = (user: UserConfig): string[] =>
  listIn(user, "mine");

export const withAgentPins = (
  user: UserConfig,
  ids: readonly unknown[],
): UserConfig => withList(user, "pins", ids);
export const withAgentMine = (
  user: UserConfig,
  ids: readonly unknown[],
): UserConfig => withList(user, "mine", ids);

export function withAgentPin(
  user: UserConfig,
  id: string,
  pinned: boolean,
): UserConfig {
  const rest = agentPinsIn(user).filter((x) => x !== id);
  return withAgentPins(user, pinned ? [id, ...rest] : rest);
}

export function agentPinsOf(read: () => UserConfig = readUserConfig): string[] {
  try {
    return agentPinsIn(read());
  } catch {
    return [];
  }
}

export function agentMineOf(read: () => UserConfig = readUserConfig): string[] {
  try {
    return agentMineIn(read());
  } catch {
    return [];
  }
}

export function setAgentPins(ids: readonly unknown[]): string[] {
  const next = withAgentPins(readUserConfig(), ids);
  writeUserConfig(next);
  return agentPinsIn(next);
}

export function setAgentMine(ids: readonly unknown[]): string[] {
  const next = withAgentMine(readUserConfig(), ids);
  writeUserConfig(next);
  return agentMineIn(next);
}

export function setAgentPinned(id: string, pinned: boolean): string[] {
  const next = withAgentPin(readUserConfig(), id, pinned);
  writeUserConfig(next);
  return agentPinsIn(next);
}

export function annotateRows(
  rows: readonly object[],
  orderOf: (ws: string) => readonly string[],
): void {
  const all = rows as Record<string, unknown>[];
  for (const r of all)
    if (r.kind === "agent" && typeof r.agent === "string") {
      const place = placeInOrder(orderOf, String(r.workspace), r.agent);
      if (place !== undefined) r.place = place;
    }
  annotateOrder(all, agentPinsOf(), agentMineOf());
}

export function annotateOrder(
  rows: Record<string, unknown>[],
  pins: readonly string[],
  mine: readonly string[],
): void {
  const pin = new Map(pins.map((id, i) => [id, i]));
  const place = new Map(mine.map((id, i) => [id, i]));
  for (const r of rows) {
    if (r.kind !== "agent" || typeof r.agent !== "string") continue;
    const p = pin.get(r.agent);
    if (p !== undefined) {
      r.pinned = true;
      r.pin = p;
    }
    const m = place.get(r.agent);
    if (m !== undefined) r.mine = m;
  }
}

export function reorderVisible(
  stored: readonly string[],
  shown: readonly unknown[],
): string[] {
  const first = parseAgentOrder(shown);
  const placed = new Set(first);
  return [...first, ...stored.filter((id) => !placed.has(id))];
}

export function setPinOrder(shown: readonly unknown[]): string[] {
  return setAgentPins(reorderVisible(agentPinsOf(), shown));
}

export function setMineOrder(shown: readonly unknown[]): string[] {
  return setAgentMine(reorderVisible(agentMineOf(), shown));
}
