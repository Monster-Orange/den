import { readAgentsConfig, type UserConfig } from "./den-config.js";

export function agentsLimitsData(user?: UserConfig) {
  try {
    const a = readAgentsConfig(undefined, user);
    return {
      max_concurrent: a.maxConcurrent,
      max_subagents: a.maxSubagents ?? 2 * a.maxConcurrent,
      subagents_respect_load_hold: a.subagentsRespectLoadHold !== false,
      max_per_project: a.maxPerProject,
    };
  } catch {
    return null;
  }
}
