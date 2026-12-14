import { ROTATE_KEYS } from "../../shared/agents/rotate-settings.js";
import type { RotationPolicy } from "../../shared/agents/rotation.js";

export function rotationShow(
  e: RotationPolicy & { agent: string },
  json: boolean,
): string[] {
  const value = {
    after_compactions: e.afterCompactions || "never",
    on_due: e.onDue,
    on_pr_merged: e.onPrMerged,
    after_context_tokens: e.afterContextTokens || "never",
    daily_hour: (e.dailyHour ?? -1) < 0 ? "off" : e.dailyHour,
    relaunch_gap_minutes: e.relaunchGapMinutes,
  };
  const settings = ROTATE_KEYS.map(
    (k) => [k, { value: value[k], from: e.from?.[k] }] as const,
  );
  if (json)
    return [
      JSON.stringify(
        { agent: e.agent, settings: Object.fromEntries(settings) },
        null,
        2,
      ),
    ];
  const width = Math.max(...ROTATE_KEYS.map((k) => k.length));
  return [
    `agent ${e.agent}:`,
    ...settings.map(
      ([k, s]) =>
        `  ${k.padEnd(width)}  ${String(s.value)}  (from ${s.from ?? "default"})`,
    ),
  ];
}
