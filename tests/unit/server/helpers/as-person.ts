import * as fs from "fs";
import * as path from "path";
import { sessionPaths } from "../../../../src/sessions/paths.js";

interface Held {
  depth: number;
  saved: Map<string, string>;
}

const held = new Map<string, Held>();

const UNOWNED_PID = 2147483647;

function unplaceSessions(dir: string): Map<string, string> {
  const saved = new Map<string, string>();
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return saved;
  }
  for (const n of names) {
    if (!n.endsWith(".json")) continue;
    const file = path.join(dir, n);
    try {
      const raw = fs.readFileSync(file, "utf-8");
      const rec = JSON.parse(raw) as Record<string, unknown>;
      saved.set(file, raw);
      fs.writeFileSync(file, JSON.stringify({ ...rec, pid: UNOWNED_PID }));
    } catch {
      saved.delete(file);
    }
  }
  return saved;
}

function restoreSessions(saved: Map<string, string>): void {
  for (const [file, raw] of saved) {
    try {
      if (fs.existsSync(file)) fs.writeFileSync(file, raw);
    } catch {
      continue;
    }
  }
}

export async function asPerson<T>(
  stateDir: string,
  call: () => Promise<T>,
): Promise<T> {
  const dir = sessionPaths(stateDir).dir;
  let h = held.get(dir);
  if (!h) {
    h = { depth: 0, saved: unplaceSessions(dir) };
    held.set(dir, h);
  }
  h.depth += 1;
  try {
    return await call();
  } finally {
    h.depth -= 1;
    if (h.depth === 0) {
      held.delete(dir);
      restoreSessions(h.saved);
    }
  }
}

export function asPersonIf<T>(
  isPerson: boolean,
  stateDir: string,
  call: () => Promise<T>,
): Promise<T> {
  return isPerson ? asPerson(stateDir, call) : call();
}
