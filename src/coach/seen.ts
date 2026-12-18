import * as fs from "fs";
import * as path from "path";
import { writePrivate } from "../shared/agents/records.js";

function seenFile(stateDir: string): string {
  return path.join(stateDir, "coach", "seen.json");
}

export function readSeen(stateDir: string): string[] {
  try {
    const v: unknown = JSON.parse(fs.readFileSync(seenFile(stateDir), "utf-8"));
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function markSeen(stateDir: string, ids: readonly string[]): void {
  const all = new Set([...readSeen(stateDir), ...ids]);
  writePrivate(seenFile(stateDir), JSON.stringify([...all]) + "\n");
}
