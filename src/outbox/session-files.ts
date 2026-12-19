import * as fs from "node:fs";
import * as path from "node:path";

export type SessionSocket = { path: string; key: string; startedAt?: number };

type ReadText = (file: string) => string;
const readText: ReadText = (file) => fs.readFileSync(file, "utf8");

export const locateSession = (
  home: string,
  pid: number,
  read: ReadText = readText,
): SessionSocket | null => {
  const dir = path.join(home, ".claude", "sessions");
  try {
    const info = JSON.parse(read(path.join(dir, `${pid}.json`))) as {
      messagingSocketPath?: unknown;
      startedAt?: unknown;
    };
    const sock = info.messagingSocketPath;
    if (typeof sock !== "string" || !path.isAbsolute(sock) || !sock.endsWith(".sock")) return null;
    const keyFile = fs.readdirSync(dir).find((f) => f.startsWith(`${pid}.`) && f.endsWith(".key"));
    if (!keyFile) return null;
    const key = read(path.join(dir, keyFile)).trim();
    if (!key) return null;
    return { path: sock, key, ...(typeof info.startedAt === "number" ? { startedAt: info.startedAt } : {}) };
  } catch {
    return null;
  }
};

export const locateSessionById = (
  home: string,
  sessionId: string,
  read: ReadText = readText,
): SessionSocket | null => {
  if (!sessionId) return null;
  const dir = path.join(home, ".claude", "sessions");
  try {
    for (const f of fs.readdirSync(dir)) {
      if (!/^\d+\.json$/.test(f)) continue;
      let info: { pid?: unknown; sessionId?: unknown };
      try {
        info = JSON.parse(read(path.join(dir, f))) as typeof info;
      } catch {
        continue;
      }
      if (info.sessionId === sessionId && typeof info.pid === "number") {
        return locateSession(home, info.pid, read);
      }
    }
  } catch {
    return null;
  }
  return null;
};
