import type { UserConfig } from "../../shared/den-config.js";
import {
  patchCoachEnabled,
  patchCoachIdleMinutes,
  patchCoachFlag,
  patchCoachRunAt,
} from "../../coach/settings.js";

export const AGENTS_LAYOUTS = ["focus", "tabs", "tile"] as const;
export type AgentsLayout = (typeof AGENTS_LAYOUTS)[number];
export const AGENTS_LAYOUT_DEFAULT: AgentsLayout = "focus";

const isLayout = (v: unknown): v is AgentsLayout =>
  typeof v === "string" && (AGENTS_LAYOUTS as readonly string[]).includes(v);

export function agentsLayout(user: UserConfig): AgentsLayout {
  const v = (user.agents as { layout?: unknown } | undefined)?.layout;
  return isLayout(v) ? v : AGENTS_LAYOUT_DEFAULT;
}

export function patchAgentsLayout(
  user: UserConfig,
  v: unknown,
): { ok: true } | { ok: false; error: string } {
  if (v !== null && !isLayout(v))
    return {
      ok: false,
      error: `agents_layout must be one of ${AGENTS_LAYOUTS.map((l) => `"${l}"`).join(", ")}, or null`,
    };
  const agents = { ...(user.agents ?? {}) } as Record<string, unknown>;
  if (v === null) delete agents.layout;
  else agents.layout = v;
  if (Object.keys(agents).length) user.agents = agents as UserConfig["agents"];
  else delete user.agents;
  return { ok: true };
}

export const AGENTS_LIST_VIEWS = ["need", "project", "mine"] as const;
export type AgentsListView = (typeof AGENTS_LIST_VIEWS)[number];

const isListView = (v: unknown): v is AgentsListView =>
  typeof v === "string" && (AGENTS_LIST_VIEWS as readonly string[]).includes(v);

export function agentsListView(user: UserConfig): AgentsListView | null {
  const v = (user.agents as { list_view?: unknown } | undefined)?.list_view;
  return isListView(v) ? v : null;
}

export function patchAgentsListView(
  user: UserConfig,
  v: unknown,
): { ok: true } | { ok: false; error: string } {
  if (v !== null && !isListView(v))
    return {
      ok: false,
      error: `agents_list_view must be one of ${AGENTS_LIST_VIEWS.map((l) => `"${l}"`).join(", ")}, or null`,
    };
  const agents = { ...(user.agents ?? {}) } as Record<string, unknown>;
  if (v === null) delete agents.list_view;
  else agents.list_view = v;
  if (Object.keys(agents).length) user.agents = agents as UserConfig["agents"];
  else delete user.agents;
  return { ok: true };
}

export const HELPERS_SHOWN = [1, 3, 5, 10] as const;
export const HELPERS_SHOWN_DEFAULT = 3;

const isShown = (v: unknown): v is number =>
  typeof v === "number" && (HELPERS_SHOWN as readonly number[]).includes(v);

export function helpersShown(user: UserConfig): number {
  const v = (user.agents as { helpers_shown?: unknown } | undefined)
    ?.helpers_shown;
  return isShown(v) ? v : HELPERS_SHOWN_DEFAULT;
}

export function patchHelpersShown(
  user: UserConfig,
  v: unknown,
): { ok: true } | { ok: false; error: string } {
  if (v !== null && !isShown(v))
    return {
      ok: false,
      error: `agents_helpers_shown must be one of ${HELPERS_SHOWN.join(", ")}, or null`,
    };
  const agents = { ...(user.agents ?? {}) } as Record<string, unknown>;
  if (v === null) delete agents.helpers_shown;
  else agents.helpers_shown = v;
  if (Object.keys(agents).length) user.agents = agents as UserConfig["agents"];
  else delete user.agents;
  return { ok: true };
}

export const COACH_COUNTS = ["total", "per_day"] as const;
export type CoachCounts = (typeof COACH_COUNTS)[number];
export const COACH_COUNTS_DEFAULT: CoachCounts = "total";

const isCounts = (v: unknown): v is CoachCounts =>
  typeof v === "string" && (COACH_COUNTS as readonly string[]).includes(v);

export function coachCounts(user: UserConfig): CoachCounts {
  const v = (user.agents as { coach_counts?: unknown } | undefined)
    ?.coach_counts;
  return isCounts(v) ? v : COACH_COUNTS_DEFAULT;
}

export function patchCoachCounts(
  user: UserConfig,
  v: unknown,
): { ok: true } | { ok: false; error: string } {
  if (v !== null && !isCounts(v))
    return {
      ok: false,
      error: `coach_counts must be one of ${COACH_COUNTS.map((c) => `"${c}"`).join(", ")}, or null`,
    };
  const agents = { ...(user.agents ?? {}) } as Record<string, unknown>;
  if (v === null) delete agents.coach_counts;
  else agents.coach_counts = v;
  if (Object.keys(agents).length) user.agents = agents as UserConfig["agents"];
  else delete user.agents;
  return { ok: true };
}

export function patchCoachPrefs(
  user: UserConfig,
  counts: unknown,
  c: unknown,
): { ok: true } | { ok: false; error: string } {
  if (c !== undefined) {
    const { enabled, run_at, idle_minutes, triage, ...rest } = (c ?? {}) as Record<
      string,
      unknown
    >;
    if (c === null || typeof c !== "object" || Array.isArray(c))
      return {
        ok: false,
        error: "coach is an object: enabled, run_at, idle_minutes, triage",
      };
    if (Object.keys(rest).length)
      return {
        ok: false,
        error: "coach takes only enabled, run_at, idle_minutes and triage",
      };
    if (run_at !== undefined && run_at !== null) {
      const r = patchCoachRunAt({}, run_at);
      if (!r.ok) return r;
    }
    if (idle_minutes !== undefined && idle_minutes !== null) {
      const r = patchCoachIdleMinutes({}, idle_minutes);
      if (!r.ok) return r;
    }
    if (
      enabled !== undefined &&
      enabled !== null &&
      typeof enabled !== "boolean"
    )
      return { ok: false, error: "coach.enabled is true, false or null" };
    if (triage !== undefined && triage !== null && typeof triage !== "boolean")
      return { ok: false, error: "coach.triage is true, false or null" };
  }
  if (counts !== undefined) {
    const r = patchCoachCounts(user, counts);
    if (!r.ok) return r;
  }
  const on = (c as { enabled?: unknown } | undefined)?.enabled;
  const at = (c as { run_at?: unknown } | undefined)?.run_at;
  if (at !== undefined) {
    const r = patchCoachRunAt(user as Record<string, unknown>, at);
    if (!r.ok) return r;
  }
  const idle = (c as { idle_minutes?: unknown } | undefined)?.idle_minutes;
  if (idle !== undefined) {
    const r = patchCoachIdleMinutes(user as Record<string, unknown>, idle);
    if (!r.ok) return r;
  }
  const triage = (c as { triage?: unknown } | undefined)?.triage;
  if (triage !== undefined) {
    const r = patchCoachFlag("triage")(user as Record<string, unknown>, triage);
    if (!r.ok) return r;
  }
  if (on === undefined) return { ok: true };
  return patchCoachEnabled(user as Record<string, unknown>, on);
}

function patchForget(
  user: UserConfig,
  key: "pins" | "mine",
  v: unknown,
): { ok: true } | { ok: false; error: string } {
  if (v !== null)
    return { ok: false, error: `agents_${key} takes only null: it clears it` };
  const agents = { ...(user.agents ?? {}) } as Record<string, unknown>;
  delete agents[key];
  if (Object.keys(agents).length) user.agents = agents as UserConfig["agents"];
  else delete user.agents;
  return { ok: true };
}

const keptCount = (user: UserConfig, key: "pins" | "mine"): number => {
  const v = (user.agents as Record<string, unknown> | undefined)?.[key];
  return Array.isArray(v) ? v.length : 0;
};

export const agentPrefs = (user: UserConfig) => ({
  agents_pins_count: keptCount(user, "pins"),
  agents_mine_count: keptCount(user, "mine"),
  agents_layout: agentsLayout(user),
  agents_list_view: agentsListView(user),
  agents_helpers_shown: helpersShown(user),
});

export type AgentPrefsBody = {
  agents_layout?: unknown;
  agents_list_view?: unknown;
  agents_helpers_shown?: unknown;
  agents_pins?: unknown;
  agents_mine?: unknown;
  coach_counts?: unknown;
  agents_account_pairs?: unknown;
};

export function patchAgentPrefs(
  user: UserConfig,
  body: AgentPrefsBody,
): { ok: true } | { ok: false; error: string } {
  const steps: [unknown, typeof patchAgentsLayout][] = [
    [body.agents_layout, patchAgentsLayout],
    [body.agents_list_view, patchAgentsListView],
    [body.agents_helpers_shown, patchHelpersShown],
    [body.agents_pins, (u, v) => patchForget(u, "pins", v)],
    [body.agents_mine, (u, v) => patchForget(u, "mine", v)],
  ];
  for (const [v, patch] of steps) {
    const r = v === undefined ? { ok: true as const } : patch(user, v);
    if (!r.ok) return r;
  }
  return { ok: true };
}
