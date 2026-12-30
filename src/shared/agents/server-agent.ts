import * as fs from "fs";
import * as path from "path";
import { enginePath } from "../engine.js";

export const SERVER_SCOPE = "den-server";

export const SERVER_AGENT_ID = "server";
export const SERVER_PERSONA_ID = "server";
export const SERVER_AGENT_STARTED = path.join("server-agent", "started");
export const SERVER_AGENT_PRESENT = path.join("server-agent", "present");

export const SERVER_PACK_DIR = enginePath(
  "src",
  "shared",
  "agents",
  "server-pack",
);

export function isServerScope(ws: unknown): boolean {
  return ws === SERVER_SCOPE;
}

export function serverAgentDir(stateDir: string): string {
  const dir = path.join(stateDir, "server-agent");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

export function serverAgentName(title: string): string {
  return `${title} agent`;
}

export function reservedWorkspaceError(ws: string): string | null {
  return isServerScope(ws)
    ? `"${ws}" is reserved for the server agent; pick another project name`
    : null;
}
