import {
  DEFAULT_INTENT,
  intentOf,
  type PermissionIntent,
} from "./permissions.js";

export type ModeSource = "own" | "project" | "install" | "persona" | "default";

export const MODE_SOURCES: readonly ModeSource[] = [
  "own",
  "project",
  "install",
  "persona",
  "default",
];

export interface ModeInputs {
  own?: PermissionIntent;
  project?: PermissionIntent;
  install?: PermissionIntent;
  persona?: string;
}

export interface EffectiveMode {
  mode: PermissionIntent | undefined;
  source: ModeSource;
}

export function resolveMode(i: ModeInputs): EffectiveMode {
  if (i.own) return { mode: i.own, source: "own" };
  if (i.project) return { mode: i.project, source: "project" };
  if (i.install) return { mode: i.install, source: "install" };
  if (i.persona !== undefined)
    return { mode: intentOf(i.persona), source: "persona" };
  return { mode: DEFAULT_INTENT, source: "default" };
}
