import { GATE_DEFAULTS } from "./rules.js";

export const GATE_LIMITS: Record<
  string,
  { min: number; max: number; int: boolean }
> = {
  cpu_slots: { min: 1, max: 64, int: true },
  cpu_slots_beside_browser: { min: 0, max: 64, int: true },
  cpu_slots_beside_release_browser: { min: 0, max: 64, int: true },
  local_browser_slots: { min: 1, max: 64, int: true },
  cpu_hold_load: { min: 0, max: 1024, int: false },
  load_hold_per_core: { min: 0, max: 64, int: false },
  max_start_load: { min: 0, max: 1024, int: false },
  max_start_wait_minutes: { min: 0, max: 24 * 60, int: true },
  reap_grace_seconds: { min: 0, max: 600, int: true },
  memory_free_min_percent: { min: 0, max: 90, int: false },
  swap_hold_gb: { min: 0, max: 1024, int: false },
  swap_grow_gb: { min: 0, max: 1024, int: false },
  swap_grow_window_seconds: { min: 30, max: 3600, int: true },
  memory_reading_keep_seconds: { min: 0, max: 3600, int: true },
  lock_wait_seconds: { min: 1, max: 600, int: true },
  vm_memory_share: { min: 0.1, max: 4, int: false },
  overrun_margin_minutes: { min: 0, max: 24 * 60, int: false },
  overrun_bell_multiple: { min: 1, max: 100, int: false },
  remote_renew_seconds: { min: 5, max: 3600, int: true },
  remote_lapse_seconds: { min: 10, max: 24 * 3600, int: true },
  remote_max_slots: { min: 1, max: 256, int: true },
  remote_max_asks: { min: 1, max: 256, int: true },
  priority_max: { min: 0, max: 16, int: true },
  priority_pass_limit_minutes: { min: 0, max: 24 * 60, int: false },
  release_pass_other_kind_minutes: { min: 0, max: 24 * 60, int: false },
  priority_agents: { min: 0, max: 1, int: true },
  priority_runners: { min: 0, max: 1, int: true },
  claim_minutes: { min: 1, max: 24 * 60, int: false },
  mcp_renew_minutes: { min: 1, max: 24 * 60, int: false },
  mcp_lapse_minutes: { min: 1, max: 7 * 24 * 60, int: false },
  mcp_grace_minutes: { min: 0, max: 7 * 24 * 60, int: false },
  waiter_return_minutes: { min: 0, max: 24 * 60, int: false },
  holder_silent_minutes: { min: 1, max: 24 * 60, int: false },
  box_check_timeout_seconds: { min: 1, max: 25, int: true },
  box_recheck_seconds: { min: 1, max: 24 * 3600, int: true },
  browser_requires_container: { min: 0, max: 2, int: true },
  route_agents: { min: 0, max: 1, int: true },
  throwaway_sweep: { min: 0, max: 1, int: true },
};

export const goneHolderSettings = <
  K extends "waiter_return_minutes" | "holder_silent_minutes",
>(
  num: (key: K, fallback: number) => number,
) => ({
  waiterReturnMinutes: num(
    "waiter_return_minutes" as K,
    GATE_DEFAULTS.waiterReturnMinutes,
  ),
  holderSilentMinutes: num(
    "holder_silent_minutes" as K,
    GATE_DEFAULTS.holderSilentMinutes,
  ),
});
