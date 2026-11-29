import { spawnSync } from "child_process";
import { intentOf, type PermissionIntent } from "./permissions.js";

export type CommandLineOf = (pid: number) => string | null;

export const psCommandLine: CommandLineOf = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  try {
    const r = spawnSync("ps", ["-o", "args=", "-p", String(pid)], {
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 5_000,
      maxBuffer: 4 * 1024 * 1024,
    });
    return r.status === 0 ? (r.stdout ?? "").trim() || null : null;
  } catch {
    return null;
  }
};

export function intentOfCommandLine(
  line: string | null,
): PermissionIntent | undefined {
  if (!line) return undefined;
  if (/(^|\s)--dangerously-skip-permissions(\s|$)/.test(line)) return "all";
  const m = /(?:^|\s)--permission-mode(?:=|\s+)([A-Za-z]+)(?:\s|$)/.exec(line);
  return m ? intentOf(m[1]) : undefined;
}

export function runningIntent(
  pid: number,
  token: string | undefined,
  commandLineOf: CommandLineOf = psCommandLine,
): PermissionIntent | undefined {
  if (!token) return undefined;
  const line = commandLineOf(pid);
  if (!line || !line.split(/\s+/).includes(token)) return undefined;
  return intentOfCommandLine(line);
}
