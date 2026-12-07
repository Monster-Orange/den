import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";

export interface EngineStamp {
  version: string | null;
  buildId: string | null;
}

export function readEngineStamp(engineRoot: string): EngineStamp {
  try {
    const raw = fs.readFileSync(path.join(engineRoot, "package.json"));
    const pkg = JSON.parse(raw.toString("utf-8")) as { version?: unknown };
    return {
      version: typeof pkg.version === "string" ? pkg.version : null,
      buildId: createHash("sha256").update(raw).digest("hex").slice(0, 12),
    };
  } catch {
    return { version: null, buildId: null };
  }
}

export interface EngineCheck {
  loaded: EngineStamp;
  onDisk: EngineStamp;
  stale: boolean;
}

export const ENGINE_CHECK_TTL_MS = 3_000;

export function engineWatch(
  engineRoot: () => string,
  opts: { ttlMs?: number; now?: () => number } = {},
): { loaded: EngineStamp; check(): EngineCheck } {
  const ttl = opts.ttlMs ?? ENGINE_CHECK_TTL_MS;
  const now = opts.now ?? Date.now;
  const loaded = readEngineStamp(engineRoot());
  let cache: { at: number; value: EngineCheck } | null = null;
  return {
    loaded,
    check() {
      const t = now();
      if (cache && t - cache.at < ttl) return cache.value;
      const onDisk = readEngineStamp(engineRoot());
      const stale =
        onDisk.buildId !== null &&
        loaded.buildId !== null &&
        onDisk.buildId !== loaded.buildId;
      cache = { at: t, value: { loaded, onDisk, stale } };
      return cache.value;
    },
  };
}

export function engineStaleMessage(c: EngineCheck, cli: string): string {
  const same = c.onDisk.version === c.loaded.version;
  const v = (s: EngineStamp) =>
    (s.version ?? "an unknown version") +
    (same && s.buildId ? ` (build ${s.buildId})` : "");
  return (
    `Den was updated to ${v(c.onDisk)}. This server is still running ${v(c.loaded)}. ` +
    `Restart it: ${cli} web restart (or your service restart).`
  );
}

export function toolsStaleMessage(c: EngineCheck, agent: boolean): string {
  const same = c.onDisk.version === c.loaded.version;
  const v = (s: EngineStamp) =>
    (s.version ?? "an unknown version") +
    (same && s.buildId ? ` (build ${s.buildId})` : "");
  return (
    `Note: Den was updated to ${v(c.onDisk)} after these Den tools started on ${v(c.loaded)}. ` +
    `They still run ${v(c.loaded)}'s code, so anything ${v(c.onDisk)} added is missing from this answer. ` +
    (agent
      ? `Den restarts you at your next idle to load ${v(c.onDisk)}'s tools: the restart keeps this conversation. If it hasn't, ask the person to restart you from Den.`
      : `Reconnect this MCP server in your client to load ${v(c.onDisk)}'s tools.`)
  );
}
