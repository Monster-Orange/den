import type { GateEntry } from "./rules.js";

export const AWAY_HOLDS_MS = 2 * 60_000;
const AWAY_REFRESH_MS = 30_000;
export { PASS_NOTICE_AFTER } from "./pass-notice.js";

type Mcp = NonNullable<GateEntry["mcp"]>;

export const waitsForPrompt = (e: GateEntry, now: number): boolean =>
  !e.grantedAt &&
  !!e.mcp?.awayAt &&
  now - Date.parse(e.mcp.awayAt) <= AWAY_HOLDS_MS;

export function markedAway(e: GateEntry, away: boolean, now: number): boolean {
  if (!e.mcp || e.grantedAt) return false;
  if (!away) {
    if (!e.mcp.awayAt) return false;
    delete e.mcp.awayAt;
    return true;
  }
  if (e.mcp.awayAt && now - Date.parse(e.mcp.awayAt) < AWAY_REFRESH_MS)
    return false;
  e.mcp.awayAt = new Date(now).toISOString();
  return true;
}

export function grantedMcp(
  m: Mcp,
  o: { claimed: boolean; at: string; claimBy: string },
): Mcp {
  const { install, passes, firstAskedAt } = m;
  return {
    install,
    ...(passes ? { passes, firstAskedAt } : {}),
    ...(o.claimed ? { renewedAt: o.at } : { claimBy: o.claimBy }),
  };
}

export function passOn(e: GateEntry): { passes: number } {
  const m = e.mcp!;
  m.passes = (m.passes ?? 0) + 1;
  m.firstAskedAt ??= e.askedAt;
  delete m.claimBy;
  return { passes: m.passes };
}

export function waitView(
  e: GateEntry,
  now: number,
): { passes?: number; firstAskedAt?: string; waitingForPrompt?: true } {
  return {
    ...(e.mcp?.passes
      ? { passes: e.mcp.passes, firstAskedAt: e.mcp.firstAskedAt }
      : {}),
    ...(waitsForPrompt(e, now) ? { waitingForPrompt: true as const } : {}),
  };
}
