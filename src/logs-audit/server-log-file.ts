import * as fs from "fs";
import * as path from "path";
import { redactSecrets } from "../secrets/redact.js";

export const SERVER_LOG_LIMITS = {
  max_mb: { def: 20, min: 1, max: 1024 },
  slow_request_ms: { def: 3000, min: 100, max: 600_000 },
  event_loop_lag_ms: { def: 1000, min: 50, max: 600_000 },
} as const;

export function serverLogSetting(
  user: unknown,
  key: "slow_request_ms" | "event_loop_lag_ms",
): number {
  const b =
    user && typeof user === "object"
      ? (user as { server_log?: unknown }).server_log
      : undefined;
  const v =
    b && typeof b === "object" ? (b as Record<string, unknown>)[key] : null;
  const { def, min, max } = SERVER_LOG_LIMITS[key];
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max
    ? v
    : def;
}

const LEVELS = new Set(["warn", "error"]);

export function serverLogPath(stateDir: string): string {
  return path.join(stateDir, "logs", "server.log");
}

export function serverLogMaxBytes(user: unknown): number {
  const b =
    user && typeof user === "object"
      ? (user as { server_log?: unknown }).server_log
      : undefined;
  const v =
    b && typeof b === "object" ? (b as { max_mb?: unknown }).max_mb : null;
  const { def, min, max } = SERVER_LOG_LIMITS.max_mb;
  const mb =
    typeof v === "number" && Number.isFinite(v) && v >= min && v <= max
      ? v
      : def;
  return Math.floor(mb * 1024 * 1024);
}

export function serverLogWriter(o: {
  stateDir: () => string;
  maxBytes: () => number;
  now?: () => Date;
}): (kind: string, text: string) => void {
  return (kind, text) => {
    if (!LEVELS.has(kind)) return;
    try {
      const file = serverLogPath(o.stateDir());
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      const line = `${(o.now?.() ?? new Date()).toISOString()} ${kind} ${redactSecrets(text)}\n`;
      let size = 0;
      try {
        size = fs.statSync(file).size;
      } catch {
        /* empty */
      }
      if (size > 0 && size + Buffer.byteLength(line) > o.maxBytes())
        fs.renameSync(file, `${file}.1`);
      fs.appendFileSync(file, line, { mode: 0o600 });
    } catch {
      /* empty */
    }
  };
}
