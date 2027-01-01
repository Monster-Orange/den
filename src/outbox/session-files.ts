import * as fs from "node:fs";
import * as path from "node:path";

export type SessionSocket = { path: string; key: string; startedAt?: number };

type ReadText = (file: string) => string;
const readText: ReadText = (file) => fs.readFileSync(file, "utf8");

const sessionsDir = (home: string, env: NodeJS.ProcessEnv): string =>
  path.join(env.CLAUDE_CONFIG_DIR || path.join(home, ".claude"), "sessions");

export const locateSession = (
  home: string,
  pid: number,
  read: ReadText = readText,
  env: NodeJS.ProcessEnv = {},
): SessionSocket | null => {
  const dir = sessionsDir(home, env);
  try {
    const info = JSON.parse(read(path.join(dir, `${pid}.json`))) as {
      messagingSocketPath?: unknown;
      startedAt?: unknown;
    };
    const sock = info.messagingSocketPath;
    if (
      typeof sock !== "string" ||
      !path.isAbsolute(sock) ||
      !sock.endsWith(".sock")
    )
      return null;
    const keyFile = fs
      .readdirSync(dir)
      .find((f) => f.startsWith(`${pid}.`) && f.endsWith(".key"));
    if (!keyFile) return null;
    const key = read(path.join(dir, keyFile)).trim();
    if (!key) return null;
    return {
      path: sock,
      key,
      ...(typeof info.startedAt === "number"
        ? { startedAt: info.startedAt }
        : {}),
    };
  } catch {
    return null;
  }
};

export const locateSessionById = (
  home: string,
  sessionId: string,
  read: ReadText = readText,
  env: NodeJS.ProcessEnv = {},
): SessionSocket | null => {
  if (!sessionId) return null;
  const dir = sessionsDir(home, env);
  try {
    let latest: { pid: number; at: number } | undefined;
    for (const f of fs.readdirSync(dir)) {
      if (!/^\d+\.json$/.test(f)) continue;
      let info: { pid?: unknown; sessionId?: unknown; startedAt?: unknown };
      try {
        info = JSON.parse(read(path.join(dir, f))) as typeof info;
      } catch {
        continue;
      }
      if (info.sessionId !== sessionId || typeof info.pid !== "number")
        continue;
      const at = typeof info.startedAt === "number" ? info.startedAt : 0;
      if (!latest || at > latest.at) latest = { pid: info.pid, at };
    }
    return latest ? locateSession(home, latest.pid, read, env) : null;
  } catch {
    return null;
  }
};

export const sessionStartedAt = (
  home: string,
  sessionId: string,
  env: NodeJS.ProcessEnv = {},
): number => {
  if (!sessionId) return 0;
  const dir = sessionsDir(home, env);
  let latest = 0;
  try {
    for (const f of fs.readdirSync(dir)) {
      if (!/^\d+\.json$/.test(f)) continue;
      try {
        const info = JSON.parse(readText(path.join(dir, f))) as {
          sessionId?: unknown;
          startedAt?: unknown;
        };
        if (info.sessionId === sessionId && typeof info.startedAt === "number")
          latest = Math.max(latest, info.startedAt);
      } catch {
        continue;
      }
    }
  } catch {
    return 0;
  }
  return latest;
};

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
};

export type Listing = { pid: number; startedAt?: number };

type Listed = { pid?: unknown; sessionId?: unknown; startedAt?: unknown };

const readListed = (file: string): Listed | null => {
  try {
    return JSON.parse(readText(file)) as Listed;
  } catch {
    return null;
  }
};

export const sessionListing = (home: string, sessionId: string, env: NodeJS.ProcessEnv = {}): Listing | null => {
  if (!sessionId) return null;
  const dir = sessionsDir(home, env);
  try {
    for (const f of fs.readdirSync(dir)) {
      if (!/^\d+\.json$/.test(f)) continue;
      const info = readListed(path.join(dir, f));
      if (info?.sessionId !== sessionId || typeof info.pid !== "number" || !alive(info.pid)) continue;
      return { pid: info.pid, ...(typeof info.startedAt === "number" ? { startedAt: info.startedAt } : {}) };
    }
  } catch {
    return null;
  }
  return null;
};

export const listsAnother = (home: string, was: Listing, sessionId: string, env: NodeJS.ProcessEnv = {}): boolean => {
  const info = readListed(path.join(sessionsDir(home, env), `${was.pid}.json`));
  return typeof info?.sessionId === "string" && info.sessionId !== sessionId && info.startedAt === was.startedAt && alive(was.pid);
};
