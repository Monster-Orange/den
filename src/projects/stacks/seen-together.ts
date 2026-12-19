import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import { getStateDir } from "../../shared/paths.js";

export type Seen = "together" | "apart" | "unknown";

type SeenWith = Record<string, string[]>;

const file = () => path.join(getStateDir(), "stack-projects-seen.json");

function read(): SeenWith {
  try {
    return JSON.parse(fs.readFileSync(file(), "utf-8")) as SeenWith;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw e;
  }
}

export function noteListed(projects: string[][]): void {
  const record = read();
  const before = JSON.stringify(record);
  for (const own of projects) {
    const others = projects.flatMap((p) => (p === own ? [] : p));
    for (const name of own)
      record[name] = [...new Set([...(record[name] ?? []), ...others])]
        .filter((n) => !own.includes(n))
        .sort();
  }
  if (JSON.stringify(record) === before) return;
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  writeFileAtomic(file(), JSON.stringify(record, null, 2) + "\n");
}

export function seenTogether(old: string[], now: string): Seen {
  const record = read();
  if (old.some((o) => record[o]?.includes(now))) return "together";
  return old.every((o) => record[o]) ? "apart" : "unknown";
}
