import * as fs from "fs";
import * as path from "path";
import { engineVersion } from "../paths.js";

export interface DenToolsOld {
  from: string;
  to: string;
}

function lastUpdate(
  stateDir: string,
): { from?: unknown; to?: unknown; at?: unknown } | null {
  try {
    return JSON.parse(
      fs.readFileSync(
        path.join(stateDir, "server-agent", "update", "state.json"),
        "utf8",
      ),
    ) as { from?: unknown; to?: unknown; at?: unknown };
  } catch {
    return null;
  }
}

export function denToolsOld(
  rec: { denVersion?: string },
  startedAt: string | undefined,
  stateDir: string,
  installed: string | undefined = engineVersion(),
): DenToolsOld | undefined {
  if (!installed) return undefined;
  if (rec.denVersion)
    return rec.denVersion === installed
      ? undefined
      : { from: rec.denVersion, to: installed };
  const u = lastUpdate(stateDir);
  if (
    !u ||
    u.to !== installed ||
    typeof u.from !== "string" ||
    u.from === installed ||
    typeof u.at !== "string" ||
    !startedAt
  )
    return undefined;
  const upd = Date.parse(u.at);
  const st = Date.parse(startedAt);
  return Number.isFinite(upd) && Number.isFinite(st) && upd > st
    ? { from: u.from, to: installed }
    : undefined;
}
