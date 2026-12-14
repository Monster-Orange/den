import * as fs from "fs";
import * as path from "path";
import type { EffectiveMode } from "./effective-mode.js";
import { checkCommands, checkIntent, INTENT_RANK } from "./permissions.js";
import type { PermissionIntent } from "./permissions.js";
import { writePrivate } from "./records.js";
import type { HubLock, Persona } from "./personas.js";

export type HubPermissions = "default" | "strict";
export type PermissionFrom = "hub_default" | "hub_strict" | "override";

export function pinnedMode(
  lock: HubLock & { mode: PermissionIntent },
  local: EffectiveMode,
): EffectiveMode {
  const set = local.source === "project" || local.source === "install";
  const mine = INTENT_RANK[local.mode!];
  const hubs = INTENT_RANK[lock.mode];
  const keeps = (set && mine < hubs) || (!lock.allowed && mine <= hubs);
  return keeps ? local : { mode: lock.mode, source: "persona" };
}

export interface HubOverride {
  mode?: PermissionIntent;
  allowedCommands?: string[];
}

export const hubPermissions = (v: unknown): HubPermissions =>
  v === "strict" ? "strict" : "default";

const dir = (stateDir: string) => path.join(stateDir, "hub-personas");
const policyFile = (stateDir: string) =>
  path.join(dir(stateDir), "policy.json");
const overridesFile = (stateDir: string) =>
  path.join(dir(stateDir), "overrides.json");

function read<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, "utf-8")) as T;
  } catch {
    return fallback;
  }
}

export const readHubPolicy = (stateDir: string): HubPermissions =>
  hubPermissions(
    read<{ permissions?: unknown }>(policyFile(stateDir), {}).permissions,
  );

export function writeHubPolicy(stateDir: string, p: HubPermissions): void {
  if (readHubPolicy(stateDir) === p && fs.existsSync(policyFile(stateDir)))
    return;
  writePrivate(policyFile(stateDir), `${JSON.stringify({ permissions: p })}\n`);
  if (p === "strict") fs.rmSync(overridesFile(stateDir), { force: true });
}

export function readHubOverrides(
  stateDir: string,
): Record<string, HubOverride> {
  return read<Record<string, HubOverride>>(overridesFile(stateDir), {});
}

export function writeHubOverride(
  stateDir: string,
  slug: string,
  override: HubOverride | null,
): void {
  const all = { ...readHubOverrides(stateDir) };
  if (override) all[slug] = override;
  else delete all[slug];
  writePrivate(overridesFile(stateDir), `${JSON.stringify(all)}\n`);
}

export function checkedOverride(raw: Record<string, unknown>): HubOverride {
  const out: HubOverride = {};
  if (raw.permission !== undefined)
    out.mode = checkIntent(raw.permission, "permission");
  if (raw.allowedCommands !== undefined)
    out.allowedCommands = checkCommands(raw.allowedCommands, "allowedCommands");
  if (out.mode === undefined && out.allowedCommands === undefined)
    throw new Error("nothing to override");
  return out;
}

export function withPolicy(
  persona: Persona,
  from: {
    hub: boolean;
    strict: boolean;
    override?: HubOverride;
    lock?: HubLock;
  },
): Persona {
  const { strict, override } = from;
  if (override && !strict)
    return {
      ...persona,
      ...(override.mode !== undefined ? { permissionMode: override.mode } : {}),
      ...(override.allowedCommands
        ? { allowedCommands: override.allowedCommands }
        : {}),
      permissionFrom: override.mode !== undefined ? "override" : "hub_default",
      commandsFrom: override.allowedCommands ? "override" : "hub_default",
      permissionLocked: false,
    };
  return {
    ...persona,
    ...(from.hub
      ? { permissionFrom: strict ? "hub_strict" : "hub_default" }
      : {}),
    permissionLocked: strict,
    ...(strict && from.lock ? { hubLock: from.lock } : {}),
  };
}
