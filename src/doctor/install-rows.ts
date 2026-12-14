import * as fs from "fs";
import * as path from "path";
import { isRegistered, neverRegisters } from "../shared/install-registry.js";
import {
  SETTINGS_LIMIT_BYTES,
  SETTINGS_WARN_BYTES,
} from "../shared/agents/settings-size.js";
import type { OnboardCheck } from "./doctor-onboard.js";

export function registryRow(
  title: string,
  reg: string,
  stateDir: string,
  running: boolean,
): { ok: boolean; detail: string } {
  if (isRegistered(reg, stateDir))
    return {
      ok: true,
      detail:
        "this install is in the install registry, so other installs' agents on this login are denied its files",
    };
  if (neverRegisters(stateDir))
    return {
      ok: true,
      detail:
        "this install's state folder is in the temp area, so it is never added to the install registry",
    };
  return running
    ? {
        ok: false,
        detail: `this install isn't in the install registry, though ${title} is running, so other installs' agents on this login aren't denied its files. Restart ${title} to add it`,
      }
    : {
        ok: true,
        detail: `this install isn't in the install registry yet: ${title} adds it at its next start`,
      };
}

export function settingsSizeRows(stateDir: string): OnboardCheck[] {
  const root = path.join(stateDir, "agent-files");
  let ids: string[] = [];
  try {
    ids = fs.readdirSync(root);
  } catch {
    return [];
  }
  return ids.sort().flatMap((id) => {
    let size = 0;
    try {
      size = fs.statSync(path.join(root, id, "settings.json")).size;
    } catch {
      return [];
    }
    if (size <= SETTINGS_WARN_BYTES) return [];
    return [
      {
        id: `agent_settings_size:${id}`,
        status: "warn" as const,
        detail: `agent ${id}'s settings file is ${size} bytes of the ${SETTINGS_LIMIT_BYTES} the runtime accepts; it can't start past that`,
        count: size,
      },
    ];
  });
}

export function sharedLoginDetail(title: string, others: number): string {
  return others
    ? `${others} other install${others === 1 ? " runs" : "s run"} as this login on this computer. Their agents are kept out of ${title}'s credentials by deny rules, which bind an agent that follows them; a separate login for each install keeps them apart for certain`
    : "no other install runs as this login on this computer";
}
