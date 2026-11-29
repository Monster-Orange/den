import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

export function claudeSessionsDir(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const base =
    env.CLAUDE_CONFIG_DIR || path.join(env.HOME || os.homedir(), ".claude");
  return path.join(base, "sessions");
}

const norm = (s: string) => s.trim().replace(/\s+/g, " ");

export function procStartOf(pid: number): string | null {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  try {
    const r = spawnSync("ps", ["-o", "lstart=", "-p", String(pid)], {
      encoding: "utf-8",
      env: { PATH: "/bin:/usr/bin", LC_ALL: "C", TZ: "UTC" },
      timeout: 5_000,
    });
    const out = r.status === 0 ? (r.stdout ?? "").trim() : "";
    return out || null;
  } catch {
    return null;
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function claudeOpenPids(
  env: NodeJS.ProcessEnv = process.env,
  exclude: readonly number[] = [],
  only?: string,
): Map<string, number> {
  const out = new Map<string, number>();
  const dir = claudeSessionsDir(env);
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return out;
  }
  for (const n of names) {
    const m = /^(\d{1,10})\.json$/.exec(n);
    if (!m) continue;
    let rec: { pid?: unknown; sessionId?: unknown; procStart?: unknown };
    try {
      const st = fs.statSync(path.join(dir, n));
      if (!st.isFile() || st.size > 64 * 1024) continue;
      rec = JSON.parse(
        fs.readFileSync(path.join(dir, n), "utf-8"),
      ) as typeof rec;
    } catch {
      continue;
    }
    if (!rec || typeof rec.sessionId !== "string") continue;
    if (only !== undefined && rec.sessionId !== only) continue;
    if (out.has(rec.sessionId)) continue;
    const pid = typeof rec.pid === "number" ? rec.pid : Number(m[1]);
    if (!Number.isInteger(pid) || pid <= 0 || exclude.includes(pid)) continue;
    if (!alive(pid)) continue;
    const started = procStartOf(pid);
    if (
      typeof rec.procStart !== "string" ||
      !started ||
      norm(started) !== norm(rec.procStart)
    )
      continue;
    out.set(rec.sessionId, pid);
  }
  return out;
}

export function claudeOpenPid(
  token: string,
  env: NodeJS.ProcessEnv = process.env,
  exclude: readonly number[] = [],
): number | null {
  return claudeOpenPids(env, exclude, token).get(token) ?? null;
}

export function openInMessage(pid: number): string {
  return `This conversation is open in another process (pid ${pid}). Close it first.`;
}
