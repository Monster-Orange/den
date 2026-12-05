import * as fs from "node:fs";
import * as path from "node:path";

export const countsFile = (stateDir: string) =>
  path.join(stateDir, "managed-files", "counts.json");

export interface ManagedCountsFile {
  at: string;
  missing: number;
  stale: number;
  projects: Record<
    string,
    { status: "ok" | "warn" | "fail"; detail: string; lines: string[] }
  >;
}

export function readManagedCounts(stateDir: string): ManagedCountsFile | null {
  try {
    return JSON.parse(
      fs.readFileSync(countsFile(stateDir), "utf-8"),
    ) as ManagedCountsFile;
  } catch {
    return null;
  }
}
