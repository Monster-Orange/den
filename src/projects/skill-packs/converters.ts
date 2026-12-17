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

export const SKILL_PACK_CONVERTERS: Record<string, PackConverter> = {
  "den-claude": { convert: buildPluginDir },
};

export const converterFor = (runtimeId: string): PackConverter | undefined =>
  Object.hasOwn(SKILL_PACK_CONVERTERS, runtimeId)
    ? SKILL_PACK_CONVERTERS[runtimeId]
    : undefined;

export const SKILL_PACK_RUNTIMES = Object.keys(SKILL_PACK_CONVERTERS);
