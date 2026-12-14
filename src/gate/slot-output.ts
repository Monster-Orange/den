import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../shared/atomic-write.js";

const EVERY_MS = 15_000;

const fileOf = (dir: string, id: string) =>
  path.join(dir, "output", id.replace(/[^A-Za-z0-9-]/g, "_"));

export function markOutput(dir: string, id: string, at: number): void {
  try {
    fs.mkdirSync(path.join(dir, "output"), { recursive: true });
    writeFileAtomic(fileOf(dir, id), String(at));
  } catch {
    return;
  }
}

export function lastOutput(dir: string, id: string): number | null {
  try {
    const at = Number(fs.readFileSync(fileOf(dir, id), "utf-8"));
    return at > 0 ? at : null;
  } catch {
    return null;
  }
}

export function keepOutputMarks(dir: string, live: readonly string[]): void {
  try {
    const keep = new Set(live.map((id) => path.basename(fileOf(dir, id))));
    for (const f of fs.readdirSync(path.join(dir, "output")))
      if (!keep.has(f)) fs.rmSync(path.join(dir, "output", f), { force: true });
  } catch {
    return;
  }
}

export function outputWatch(
  actor: string | undefined,
  dir: string,
  id: string,
  now: () => number,
): { onOutput?: () => void } {
  if (!actor || process.stdout.isTTY || process.stderr.isTTY) return {};
  let last = now();
  markOutput(dir, id, last);
  return {
    onOutput: () => {
      const at = now();
      if (at - last < EVERY_MS) return;
      last = at;
      markOutput(dir, id, at);
    },
  };
}
