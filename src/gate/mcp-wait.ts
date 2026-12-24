import type { GateEntry } from "./rules.js";

export const AWAY_HOLDS_MS = 2 * 60_000;
export const SKIPPED_TELL_MS = 10 * 60_000;
const AWAY_REFRESH_MS = 30_000;
export { PASS_NOTICE_AFTER } from "./pass-notice.js";

type Mcp = NonNullable<GateEntry["mcp"]>;

export const waitsForPrompt = (e: GateEntry, now: number): boolean =>
  !e.grantedAt &&
  !!e.mcp?.awayAt &&
  now - Date.parse(e.mcp.awayAt) <= AWAY_HOLDS_MS;

export function skipChange(
  e: GateEntry,
  away: boolean,
  now: number,
  code?: string,
): "skipped" | "skip-ended" | null {
  if (!e.mcp || e.grantedAt) return null;
  if (!away) return e.mcp.awayAt ? "skip-ended" : null;
  return waitsForPrompt(e, now) && e.mcp.awayCode === code ? null : "skipped";
}

export function markedAway(
  e: GateEntry,
  away: boolean,
  now: number,
  why?: string,
  code?: string,
): boolean {
  if (!e.mcp || e.grantedAt) return false;
  if (!away) {
    if (!e.mcp.awayAt) return false;
    delete e.mcp.awayAt;
    delete e.mcp.awaySince;
    delete e.mcp.awayWhy;
    delete e.mcp.awayCode;
    return true;
  }
  const last = e.mcp.awayAt ? Date.parse(e.mcp.awayAt) : null;
  const same = e.mcp.awayWhy === why && e.mcp.awayCode === code;
  if (last !== null && now - last < AWAY_REFRESH_MS && same) return false;
  const at = new Date(now).toISOString();
  if (last === null || now - last > AWAY_HOLDS_MS || !e.mcp.awaySince)
    e.mcp.awaySince = at;
  e.mcp.awayAt = at;
  if (why) e.mcp.awayWhy = why;
  else delete e.mcp.awayWhy;
  if (code) e.mcp.awayCode = code;
  else delete e.mcp.awayCode;
  return true;
}

export function dueSkippedNotice(e: GateEntry, now: number): number | null {
  if (!waitsForPrompt(e, now) || e.mcp!.toldSkipped) return null;
  const skipped = now - Date.parse(e.mcp!.awaySince ?? e.mcp!.awayAt!);
  if (skipped < SKIPPED_TELL_MS) return null;
  e.mcp!.toldSkipped = true;
  return skipped;
}

export function grantedMcp(
  m: Mcp,
  o: { claimed: boolean; at: string; claimBy: string },
): Mcp {
  const { install, passes, firstAskedAt, toldSkipped } = m;
  return {
    install,
    ...(toldSkipped ? { toldSkipped } : {}),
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
): {
  passes?: number;
  firstAskedAt?: string;
  waitingForPrompt?: true;
  waitingWhy?: string;
} {
  return {
    ...(e.mcp?.passes
      ? { passes: e.mcp.passes, firstAskedAt: e.mcp.firstAskedAt }
      : {}),
    ...(waitsForPrompt(e, now)
      ? {
          waitingForPrompt: true as const,
          ...(e.mcp?.awayWhy ? { waitingWhy: e.mcp.awayWhy } : {}),
        }
      : {}),
  };
}
