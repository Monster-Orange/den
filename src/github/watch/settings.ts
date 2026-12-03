export interface GithubWatchSettings {
  intervalSeconds: number;
  maxIntervalSeconds: number;
  budgetFloor: number;
  watchesMax: number;
  staleMinutes: number;
  maxOpenHours: number;
  rerunLookMinutes: number;
  retellMinutes: number;
  retellTries: number;
}

export const GITHUB_WATCH_LIMITS = {
  watch_interval_seconds: { min: 10, max: 3600, def: 60 },
  watch_max_interval_seconds: { min: 10, max: 86_400, def: 300 },
  api_budget_floor: { min: 0, max: 100_000, def: 500 },
  watches_max: { min: 1, max: 1000, def: 50 },
  watch_stale_minutes: { min: 5, max: 10_080, def: 60 },
  watch_max_open_hours: { min: 1, max: 720, def: 24 },
  rerun_look_minutes: { min: 1, max: 60, def: 5 },
  watch_retell_minutes: { min: 5, max: 45, def: 15 },
  watch_retell_tries: { min: 1, max: 10, def: 5 },
} as const;

type Key = keyof typeof GITHUB_WATCH_LIMITS;

function num(block: Record<string, unknown>, k: Key): number {
  const l = GITHUB_WATCH_LIMITS[k];
  const v = block[k];
  return typeof v === "number" &&
    Number.isInteger(v) &&
    v >= l.min &&
    v <= l.max
    ? v
    : l.def;
}

export function githubWatchSettings(user: unknown): GithubWatchSettings {
  const u = user && typeof user === "object" ? user : {};
  const g = (u as { github?: unknown }).github;
  const block =
    g && typeof g === "object" && !Array.isArray(g)
      ? (g as Record<string, unknown>)
      : {};
  const intervalSeconds = num(block, "watch_interval_seconds");
  return {
    intervalSeconds,
    maxIntervalSeconds: Math.max(
      intervalSeconds,
      num(block, "watch_max_interval_seconds"),
    ),
    budgetFloor: num(block, "api_budget_floor"),
    watchesMax: num(block, "watches_max"),
    staleMinutes: num(block, "watch_stale_minutes"),
    maxOpenHours: num(block, "watch_max_open_hours"),
    rerunLookMinutes: num(block, "rerun_look_minutes"),
    retellMinutes: num(block, "watch_retell_minutes"),
    retellTries: num(block, "watch_retell_tries"),
  };
}

export function githubWatchConfigView(user: unknown): Record<Key, number> {
  const g = githubWatchSettings(user);
  return {
    watch_interval_seconds: g.intervalSeconds,
    watch_max_interval_seconds: g.maxIntervalSeconds,
    api_budget_floor: g.budgetFloor,
    watches_max: g.watchesMax,
    watch_stale_minutes: g.staleMinutes,
    watch_max_open_hours: g.maxOpenHours,
    rerun_look_minutes: g.rerunLookMinutes,
    watch_retell_minutes: g.retellMinutes,
    watch_retell_tries: g.retellTries,
  };
}
