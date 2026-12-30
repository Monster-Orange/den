import * as fs from "fs";
import * as path from "path";
import { writePrivate } from "../shared/agents/records.js";

export interface CoachToldLog {
  read(): Record<string, string>;
  mark(id: string, at: string): void;
  unmark(id: string): void;
  keep(ids: ReadonlySet<string>): void;
  wait(id: string, line: string): void;
  waiting(): Record<string, string>;
  arrived(id: string): void;
}

export function stillWaiting(
  log: Pick<CoachToldLog, "waiting" | "arrived">,
  landed: (line: string) => boolean,
): Set<string> {
  const out = new Set<string>();
  for (const [id, line] of Object.entries(log.waiting()))
    if (landed(line)) log.arrived(id);
    else out.add(id);
  return out;
}

export function coachToldLog(stateDir: () => string): CoachToldLog {
  const file = () => path.join(stateDir(), "coach", "told.json");
  const held = () => path.join(stateDir(), "coach", "told-waiting.json");
  const load = (from: string): Record<string, string> => {
    try {
      return JSON.parse(fs.readFileSync(from, "utf-8")) ?? {};
    } catch {
      return {};
    }
  };
  const save = (to: string, v: Record<string, string>) =>
    writePrivate(to, JSON.stringify(v) + "\n");
  const read = () => load(file());
  const write = (v: Record<string, string>) => save(file(), v);
  const arrived = (id: string) => {
    const { [id]: _gone, ...rest } = load(held());
    save(held(), rest);
  };
  return {
    read,
    mark: (id, at) => write({ ...read(), [id]: at }),
    unmark: (id) => {
      const { [id]: _gone, ...rest } = read();
      write(rest);
    },
    wait: (id, line) => save(held(), { ...load(held()), [id]: line }),
    waiting: () => load(held()),
    arrived,
    keep: (ids) => {
      const was = Object.entries(read());
      const left = was.filter(([id]) => ids.has(id));
      if (left.length < was.length) write(Object.fromEntries(left));
      for (const id of Object.keys(load(held())))
        if (!ids.has(id)) arrived(id);
    },
  };
}
