import * as path from "path";

export interface SessionPaths {
  socket: string;
  lock: string;
  dir: string;
}

export function sessionPaths(stateDir: string): SessionPaths {
  return {
    socket: path.join(stateDir, "sessions.sock"),
    lock: path.join(stateDir, "sessions.lock"),
    dir: path.join(stateDir, "sessions"),
  };
}

export const MAX_SOCKET_PATH = 103;
