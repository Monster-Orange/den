import {
  overrunBell,
  queueMinOf,
  type GateEntry,
  type GateSettings,
} from "./rules.js";
import type { GateStore } from "./store.js";

export interface GateOverrunWaiting {
  kind: "gate_overrun";
  id: string;
  slot: string;
  who: string;
  label: string;
  since: string;
  estimateMin: number;
  askedMin?: number;
  overMin: number;
  agent?: string;
}

export function gateOverrunWaiting(
  entries: readonly GateEntry[],
  s: Pick<GateSettings, "overrunBellMultiple">,
  now: number,
): GateOverrunWaiting[] {
  return entries
    .filter((e) => overrunBell(e, s, now))
    .sort((a, b) => Date.parse(a.grantedAt!) - Date.parse(b.grantedAt!))
    .map((e) => {
      const held = (now - Date.parse(e.grantedAt!)) / 60_000;
      const est = queueMinOf(e) * (e.boxTimeScale ?? 1);
      const agent = e.actor?.startsWith("agent:")
        ? e.actor.slice("agent:".length)
        : "";
      return {
        kind: "gate_overrun" as const,
        id: e.id,
        slot: e.kind,
        who: e.who,
        label: e.label,
        since: e.grantedAt!,
        estimateMin: queueMinOf(e),
        ...(e.padded && e.expectedMin !== undefined
          ? { askedMin: e.estimateMin }
          : {}),
        overMin: Math.max(1, Math.round(held - est)),
        ...(agent ? { agent } : {}),
      };
    });
}

export function bellGateOverruns(
  store: Pick<GateStore, "peekAll" | "settings">,
  now = Date.now(),
): GateOverrunWaiting[] {
  return gateOverrunWaiting(store.peekAll(), store.settings(), now);
}
