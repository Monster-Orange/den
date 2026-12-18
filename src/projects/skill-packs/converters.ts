import path from "node:path";
import { buildPluginDir } from "./build.js";
import type { PackPin } from "./pin.js";

export interface PackConverter {
  convert(
    packsDir: string,
    cache: string,
    name: string,
    pin: PackPin,
    skills: readonly string[],
  ): string;
}

const skillsFolder: PackConverter["convert"] = (
  packsDir,
  cache,
  name,
  pin,
  skills,
) => path.join(buildPluginDir(packsDir, cache, name, pin, skills), "skills");

export const SKILL_PACK_CONVERTERS: Record<string, PackConverter> = {
  "den-claude": { convert: buildPluginDir },
  codex: { convert: skillsFolder },
  gemini: { convert: skillsFolder },
  grok: { convert: buildPluginDir },
};

export const converterFor = (runtimeId: string): PackConverter | undefined =>
  Object.hasOwn(SKILL_PACK_CONVERTERS, runtimeId)
    ? SKILL_PACK_CONVERTERS[runtimeId]
    : undefined;

export const SKILL_PACK_RUNTIMES = Object.keys(SKILL_PACK_CONVERTERS);

export const HUB_SKILL_RUNTIMES: readonly string[] = [
  "den-claude",
  "codex",
  "gemini",
  "grok",
];
