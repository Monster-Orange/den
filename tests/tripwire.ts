import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";

function logFile(): string | null {
  const stubs = process.env.DEN_TEST_GLOBAL_STUBS;
  if (!stubs) return null;
  return path.join(
    path.dirname(stubs),
    `opener-calls-${process.env.JEST_WORKER_ID ?? "0"}.log`,
  );
}

export function armTripwire(): void {
  clearTripwire();
}

export function tripwireCalls(): string[] {
  const file = logFile();
  if (!file) return [];
  try {
    return fs
      .readFileSync(file, "utf-8")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

export function clearTripwire(): void {
  const file = logFile();
  if (file && fs.existsSync(path.dirname(file))) fs.writeFileSync(file, "");
}

export function configLocalSnapshot(root: string): Map<string, string> {
  const out = new Map<string, string>();
  const base = path.join(root, "config", "local");
  const walk = (dir: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile())
        try {
          out.set(
            path.relative(root, p).split(path.sep).join("/"),
            createHash("sha1").update(fs.readFileSync(p)).digest("hex"),
          );
        } catch {
          /* empty */
        }
    }
  };
  walk(base);
  return out;
}

export function configLocalChanges(
  root: string,
  before: Map<string, string>,
): string[] {
  const now = configLocalSnapshot(root);
  const changed: string[] = [];
  const removed: string[] = [];
  const added: string[] = [];
  for (const [p, h] of before) {
    if (!now.has(p)) removed.push(`removed ${p}`);
    else if (now.get(p) !== h) changed.push(`changed ${p}`);
  }
  for (const p of now.keys()) if (!before.has(p)) added.push(`added ${p}`);
  return [...changed, ...removed, ...added];
}
