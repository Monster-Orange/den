import * as os from "os";
import * as path from "path";
import { readHubBinding } from "../hub-link/hub-bound.js";
import {
  personOwnPlugins,
  SKILL_PACK_RUNTIMES,
} from "../projects/skill-packs/launch.js";
import { hubSkillsKey } from "../shared/agents/hub-skills-store.js";
import type { Persona } from "../shared/agents/personas.js";
import type { LaunchInput } from "../shared/agents/runtime.js";
import type { ResolvedAgentsConfig } from "../shared/den-config.js";
import { hubSkillsFor } from "./hub-skill-delivery.js";

type Dirs = { stateDir: () => string; env?: NodeJS.ProcessEnv };

function claudeConfigDir(d: Dirs): string {
  const env = { ...process.env, ...d.env };
  return (
    env.CLAUDE_CONFIG_DIR ?? path.join(env.HOME ?? os.homedir(), ".claude")
  );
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

export function hubSkillsAtLaunch(
  d: Dirs,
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
