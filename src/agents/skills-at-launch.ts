import * as os from "os";
import * as path from "path";
import { readHubBinding } from "../hub-link/hub-bound.js";
import { skillsFromHubOn } from "../hub-link/hub-loop.js";
import { HUB_SKILL_RUNTIMES } from "../projects/skill-packs/converters.js";
import {
  agentSkillPacks,
  personOwnPlugins,
  readSkillPacksConfig,
} from "../projects/skill-packs/launch.js";
import { hubSkillsKey } from "../shared/agents/hub-skills-store.js";
import type { Persona } from "../shared/agents/personas.js";
import type { LaunchInput } from "../shared/agents/runtime.js";
import type { ResolvedAgentsConfig } from "../shared/den-config.js";
import { hubSkillRows, hubSkillsFor } from "./hub-skill-delivery.js";
import { AgentError } from "./agent-error.js";

type Dirs = { stateDir: () => string; env?: NodeJS.ProcessEnv };

function claudeConfigDir(d: Dirs): string {
  const env = { ...process.env, ...d.env };
  return (
    env.CLAUDE_CONFIG_DIR ?? path.join(env.HOME ?? os.homedir(), ".claude")
  );
}

export function ownPluginsFor(
  runtimeId: string | undefined,
  claudeDir: string,
): string[] {
  return !runtimeId || runtimeId === "den-claude"
    ? personOwnPlugins(claudeDir)
    : [];
}

function hubSwitch(cfg: ResolvedAgentsConfig): { on: boolean; url: string } {
  const [den, user] = (cfg.skillPacks?.hub ?? []) as ({
    url?: unknown;
    skills?: unknown;
  } | null)[];
  const set = user?.url ?? den?.url;
  const url = typeof set === "string" ? set.trim() : "";
  return { on: !!url && skillsFromHubOn({ hub: user }), url };
}

export function hubSkillsAtLaunch(
  d: Dirs,
  cfg: ResolvedAgentsConfig,
  persona: Persona,
  workspace: string,
  runtimeId: string | undefined,
  off?: readonly string[],
): Pick<LaunchInput, "hubSkills"> {
  const { on, url } = hubSwitch(cfg);
  if (!on || !runtimeId || !HUB_SKILL_RUNTIMES.includes(runtimeId)) return {};
  const got = hubSkillsFor({
    stateDir: d.stateDir(),
    on,
    key: hubSkillsKey(url, readHubBinding(d.stateDir())?.company),
    workspace,
    persona,
    ownPlugins: ownPluginsFor(runtimeId, claudeConfigDir(d)),
    ...(off ? { off } : {}),
  });
  return got.plugins.length || got.withheld.length
    ? { hubSkills: { plugins: got.plugins, withheld: got.withheld } }
    : {};
}

export function offeredSkills(
  d: Dirs,
  cfg: ResolvedAgentsConfig,
  persona: Persona,
  workspace: string,
  runtimeId: string | undefined,
) {
  const { on, url } = hubSwitch(cfg);
  const runtimeGets = HUB_SKILL_RUNTIMES.includes(runtimeId ?? "");
  const skills = hubSkillRows({
    stateDir: d.stateDir(),
    on,
    key: hubSkillsKey(url, readHubBinding(d.stateDir())?.company),
    workspace,
    persona,
    ownPlugins: ownPluginsFor(runtimeId, claudeConfigDir(d)),
  });
  return { on, runtimeGets, skills };
}

export function checkSkillsOff(v: unknown): string[] | undefined {
  if (v === undefined || v === null) return undefined;
  const ok =
    Array.isArray(v) &&
    v.length <= 1000 &&
    v.every(
      (x) =>
        typeof x === "string" && /^[a-z0-9-]{1,64}:[a-z0-9-]{1,64}$/.test(x),
    );
  if (!ok) throw new Error("skillsOff must be a list of pack:name ids");
  return [...new Set(v as string[])];
}

export function skillPacksFor(
  d: Dirs,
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
    throw new AgentError(`agent ${id}: ${(e as Error).message}`, {
      status: 422,
    });
  }
}

export function keepConfigDir(
  rec: { claudeConfigDir?: string },
  env: Record<string, string>,
): Record<string, string> {
  rec.claudeConfigDir = env.CLAUDE_CONFIG_DIR ?? "";
  return env;
}
