import * as os from "os";
import * as path from "path";
import { readHubBinding } from "../hub-link/hub-binding.js";
import {
  agentSkillPacks,
  personOwnPlugins,
  readSkillPacksConfig,
  SKILL_PACK_RUNTIMES,
} from "../projects/skill-packs/launch.js";
import { hubSkillsKey } from "../shared/agents/hub-skills-store.js";
import type { Persona } from "../shared/agents/personas.js";
import type { LaunchInput } from "../shared/agents/runtime.js";
import type { ResolvedAgentsConfig } from "../shared/den-config.js";
import type { AgentsResolved } from "./deps-cli.js";
import { refused } from "./deps-cli.js";
import { hubSkillsFor } from "./hub-skill-delivery.js";

function claudeConfigDir(d: AgentsResolved): string {
  const env = { ...process.env, ...d.env };
  return (
    env.CLAUDE_CONFIG_DIR ?? path.join(env.HOME ?? os.homedir(), ".claude")
  );
}

export function skillPacksFor(
  d: AgentsResolved,
  cfg: ResolvedAgentsConfig,
  persona: Persona,
  id: string,
  runtimeId: string | undefined,
): Pick<LaunchInput, "skillPacks"> {
  if (!runtimeId) return {};
  try {
    const got = agentSkillPacks({
      stateDir: d.stateDir(),
      runtimeId,
      install: readSkillPacksConfig(cfg.skillPacks?.den, cfg.skillPacks?.user),
      persona: persona.skillPacks,
      agent: cfg.agents[id]?.skillPacks,
      claudeConfigDir: claudeConfigDir(d),
    });
    return got.packs.length ? { skillPacks: got.packs } : {};
  } catch (e) {
    throw refused(`agent ${id}: ${(e as Error).message}`, [], 422);
  }
}

function hubSwitch(cfg: ResolvedAgentsConfig): { on: boolean; url: string } {
  const [den, user] = (cfg.skillPacks?.hub ?? []) as ({
    url?: unknown;
    skills?: unknown;
  } | null)[];
  const url = user?.url ?? den?.url;
  return {
    on: user?.skills === true,
    url: typeof url === "string" ? url.trim() : "",
  };
}

function hubSkillsAtLaunch(
  d: AgentsResolved,
  cfg: ResolvedAgentsConfig,
  persona: Persona,
  workspace: string,
  runtimeId: string | undefined,
): Pick<LaunchInput, "hubSkills"> {
  const { on, url } = hubSwitch(cfg);
  if (!on || !runtimeId || !SKILL_PACK_RUNTIMES.includes(runtimeId)) return {};
  const got = hubSkillsFor({
    stateDir: d.stateDir(),
    on,
    key: hubSkillsKey(url, readHubBinding(d.stateDir())?.company),
    workspace,
    persona,
    ownPlugins: personOwnPlugins(claudeConfigDir(d)),
  });
  return got.plugins.length || got.withheld.length
    ? { hubSkills: { plugins: got.plugins, withheld: got.withheld } }
    : {};
}

export const skillsAtLaunch = (
  d: AgentsResolved,
  cfg: ResolvedAgentsConfig,
  persona: Persona,
  id: string,
  workspace: string,
  runtimeId: string | undefined,
) => ({
  ...skillPacksFor(d, cfg, persona, id, runtimeId),
  ...hubSkillsAtLaunch(d, cfg, persona, workspace, runtimeId),
});
