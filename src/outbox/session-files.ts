import * as fs from "node:fs";
import * as path from "node:path";

export type SessionSocket = { path: string; key: string };

export const locateSession = (home: string, pid: number): SessionSocket | null => {
  const dir = path.join(home, ".claude", "sessions");
  try {
    const info = JSON.parse(fs.readFileSync(path.join(dir, `${pid}.json`), "utf8")) as {
      messagingSocketPath?: unknown;
    };
    const sock = info.messagingSocketPath;
    if (typeof sock !== "string" || !path.isAbsolute(sock) || !sock.endsWith(".sock")) return null;
    const keyFile = fs.readdirSync(dir).find((f) => f.startsWith(`${pid}.`) && f.endsWith(".key"));
    if (!keyFile) return null;
    const key = fs.readFileSync(path.join(dir, keyFile), "utf8").trim();
    return key ? { path: sock, key } : null;
  } catch {
    return null;
  }
};
