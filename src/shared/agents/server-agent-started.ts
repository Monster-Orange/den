import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../atomic-write.js";
import {
  conversationsFile,
  listRemovedRecords,
  readRecord,
} from "./records.js";
import {
  SERVER_AGENT_ID,
  SERVER_AGENT_STARTED,
  isServerScope,
} from "./server-agent.js";

export function noteServerAgentStarted(stateDir: string): void {
  writeFileAtomic(path.join(stateDir, SERVER_AGENT_STARTED), "1\\n");
}

const marked = (stateDir: string): boolean =>
  fs.existsSync(path.join(stateDir, SERVER_AGENT_STARTED));

const ranBeforeTheMarker = (stateDir: string): boolean =>
  isServerScope(readRecord(stateDir, SERVER_AGENT_ID)?.workspace) ||
  listRemovedRecords(stateDir).some(
    (r) => r.id === SERVER_AGENT_ID && isServerScope(r.workspace),
  ) ||
  fs.existsSync(conversationsFile(stateDir, SERVER_AGENT_ID));

export function serverAgentStarted(stateDir: string): boolean {
  return marked(stateDir) || ranBeforeTheMarker(stateDir);
}

export function serverAgentNeverStarted(stateDir: string): boolean {
  if (marked(stateDir)) return false;
  if (!ranBeforeTheMarker(stateDir)) return true;
  noteServerAgentStarted(stateDir);
  return false;
}
