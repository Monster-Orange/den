import { spawnSync } from "child_process";
import * as fs from "fs";

const HELP_TIMEOUT_MS = 10_000;
const seen = new Map<string, boolean>();

function keyOf(bin: string, flag: string): string | undefined {
  try {
    const real = fs.realpathSync(bin);
    const st = fs.statSync(real);
    return `${real}\0${st.ino}\0${st.size}\0${st.mtimeMs}\0${flag}`;
  } catch {
    return undefined;
  }
}

export function binListsFlag(
  bin: string,
  flag: string,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const key = keyOf(bin, flag);
  if (!key) return false;
  const hit = seen.get(key);
  if (hit !== undefined) return hit;
  let listed = false;
  try {
    const r = spawnSync(bin, ["--help"], {
      env,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: HELP_TIMEOUT_MS,
      maxBuffer: 1024 * 1024,
    });
    if (r.status === 0)
      listed = new RegExp(`(^|[\\s,])${flag}(?![\\w-])`, "m").test(
        `${r.stdout ?? ""}\n${r.stderr ?? ""}`,
      );
  } catch {
    listed = false;
  }
  seen.set(key, listed);
  return listed;
}
