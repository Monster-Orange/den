import * as fs from "fs";
import * as path from "path";
import { writePrivate } from "../shared/agents/records.js";

export interface CoachToldLog {
  read(): Record<string, string>;
  mark(id: string, at: string): void;
  unmark(id: string): void;
  keep(ids: ReadonlySet<string>): void;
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
  const write = (v: Record<string, string>) =>
    writePrivate(file(), JSON.stringify(v) + "\n");
  return {
    read,
    mark: (id, at) => write({ ...read(), [id]: at }),
    unmark: (id) => {
      const { [id]: _gone, ...rest } = read();
      write(rest);
    },
    keep: (ids) => {
      const was = Object.entries(read());
      const left = was.filter(([id]) => ids.has(id));
      if (left.length < was.length) write(Object.fromEntries(left));
    },
  };
}
