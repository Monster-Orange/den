import * as fs from "fs";
import * as path from "path";
import { writePrivate } from "../shared/agents/records.js";

export interface CoachToldLog {
  has(id: string, text: string): boolean;
  mark(id: string, text: string): void;
}

export function coachToldLog(stateDir: () => string): CoachToldLog {
  const file = () => path.join(stateDir(), "coach", "told.json");
  const read = (): Record<string, string> => {
    try {
      return JSON.parse(fs.readFileSync(file(), "utf-8")) ?? {};
    } catch {
      return {};
    }
  };
  return {
    has: (id, text) => read()[id] === text,
    mark: (id, text) =>
      writePrivate(file(), JSON.stringify({ ...read(), [id]: text }) + "\n"),
  };
}
