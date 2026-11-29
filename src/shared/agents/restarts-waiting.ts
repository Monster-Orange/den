import * as fs from "fs";
import * as path from "path";

export interface RestartsWaiting {
  waiting: number;
  ids: string[];
  at: string;
}

export function restartsWaitingFile(stateDir: string): string {
  return path.join(stateDir, "agents", "restarts-waiting.json");
}

export function readRestartsWaiting(stateDir: string): RestartsWaiting | null {
  try {
    const o = JSON.parse(
      fs.readFileSync(restartsWaitingFile(stateDir), "utf8"),
    ) as Partial<RestartsWaiting>;
    return typeof o.waiting === "number" &&
      Array.isArray(o.ids) &&
      typeof o.at === "string"
      ? { waiting: o.waiting, ids: o.ids.map(String), at: o.at }
      : null;
  } catch {
    return null;
  }
}

export function clearRestartsWaiting(stateDir: string): void {
  try {
    fs.rmSync(restartsWaitingFile(stateDir), { force: true });
  } catch {
    /* empty */
  }
}
