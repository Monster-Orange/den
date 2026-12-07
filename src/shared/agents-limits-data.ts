import { readAgentsConfig, type UserConfig } from "./den-config.js";

export function agentsLimitsData(user?: UserConfig) {
  try {
    const a = readAgentsConfig(undefined, user);
    return {
      max_concurrent: a.maxConcurrent,
      max_subagents: a.maxSubagents ?? 2 * a.maxConcurrent,
      subagents_respect_load_hold: a.subagentsRespectLoadHold !== false,
      restart_after_update: a.restartAfterUpdate !== false,
      max_per_project: a.maxPerProject,
      handoff_queue_minutes: Math.round(a.handoffQueueMs / 60_000),
    };
  } catch {
    return null;
  }
}
