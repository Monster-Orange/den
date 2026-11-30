import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../shared/atomic-write.js";

export const DEN_PROCS_DIR = "den-procs";

export type DenProcRole = "server" | "sessions-host" | "runner";

const dirOf = (stateDir: string) => path.join(stateDir, DEN_PROCS_DIR);

export function registerDenProcess(
  stateDir: string,
  role: DenProcRole,
  pid: number = process.pid,
): () => void {
  const dir = dirOf(stateDir);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, `${role}-${pid}.json`);
  writeFileAtomic(file, JSON.stringify({ role, pid }) + "\n", { mode: 0o600 });
  const remove = () => {
    try {
      fs.unlinkSync(file);
    } catch {
      /* empty */
    }
  };
  if (pid === process.pid) process.once("exit", remove);
  return remove;
}

export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function denProcessPids(
  stateDir: string,
  alive: (pid: number) => boolean = pidAlive,
): number[] | null {
  let names: string[];
  try {
    names = fs.readdirSync(dirOf(stateDir));
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT" ? [] : null;
  }
  const pids: number[] = [];
  for (const n of names) {
    if (!n.endsWith(".json")) continue;
    let rec: { pid?: unknown };
    try {
      rec = JSON.parse(
        fs.readFileSync(path.join(dirOf(stateDir), n), "utf-8"),
      ) as { pid?: unknown };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") continue;
      return null;
    }
    if (!rec || !Number.isInteger(rec.pid) || (rec.pid as number) <= 0)
      return null;
    if (alive(rec.pid as number)) pids.push(rec.pid as number);
  }
  return pids;
}
