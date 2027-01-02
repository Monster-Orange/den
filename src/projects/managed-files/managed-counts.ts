import * as fs from "node:fs";
import * as path from "node:path";

export const countsFile = (stateDir: string) =>
  path.join(stateDir, "managed-files", "counts.json");

export const stateFile = (stateDir: string) =>
  path.join(stateDir, "managed-files", "state.json");

export function failedRepos(stateDir: string): string[] {
  try {
    const s = JSON.parse(fs.readFileSync(stateFile(stateDir), "utf-8")) as {
      failed?: Record<string, number>;
    };
    return Object.keys(s.failed ?? {});
  } catch {
    return [];
  }
}

export interface ManagedCountsFile {
  at: string;
  missing: number;
  stale: number;
  projects: Record<
    string,
    {
      status: "ok" | "warn" | "fail";
      detail: string;
      lines: string[];
      info?: string[];
    }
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
