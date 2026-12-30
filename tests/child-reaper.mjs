import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

export const REGISTRY_DIR = path.join(os.tmpdir(), "den-test-children");

export function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e && e.code === "EPERM";
  }
}

export function records() {
  let names = [];
  try {
    names = fs.readdirSync(REGISTRY_DIR).filter((n) => n.endsWith(".json"));
  } catch {
    return [];
  }
  const out = [];
  for (const n of names) {
    const file = path.join(REGISTRY_DIR, n);
    try {
      out.push({ file, ...JSON.parse(fs.readFileSync(file, "utf-8")) });
    } catch {
      /* empty */
    }
  }
  return out;
}

function members(pgid, marker) {
  let ps = "";
  try {
    ps = execFileSync("ps", ["-A", "-o", "pid=,pgid=,command="], {
      timeout: 90_000,
      killSignal: "SIGKILL",
      encoding: "utf-8",
      maxBuffer: 32 * 1024 * 1024,
    });
  } catch {
    return [];
  }
  const pids = [];
  let marked = false;
  for (const line of ps.split("\n")) {
    const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
    if (!m || Number(m[2]) !== pgid) continue;
    pids.push(Number(m[1]));
    if (m[3].includes(marker)) marked = true;
  }
  return marked ? pids : [];
}

export function reap(pick) {
  const killed = [];
  for (const r of records()) {
    if (!pick(r)) continue;
    const pgid = Number(r.pgid);
    if (Number.isInteger(pgid) && pgid > 1 && members(pgid, r.marker).length) {
      try {
        process.kill(-pgid, "SIGKILL");
        killed.push(pgid);
      } catch {
        /* empty */
      }
    }
    try {
      fs.unlinkSync(r.file);
    } catch {
      /* empty */
    }
  }
  return killed;
}
