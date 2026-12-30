import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../atomic-write.js";
import {
  conversationsFile,
  listRemovedRecords,
  readRecord,
  removeRecord,
  restoreRecord,
} from "./records.js";
import {
  SERVER_AGENT_ID,
  SERVER_AGENT_PRESENT,
  SERVER_AGENT_STARTED,
  isServerScope,
} from "./server-agent.js";

export function noteServerAgentStarted(stateDir: string): void {
  writeFileAtomic(path.join(stateDir, SERVER_AGENT_STARTED), "1\n");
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

const presentFile = (stateDir: string): string =>
  path.join(stateDir, SERVER_AGENT_PRESENT);

function hasRecord(stateDir: string): boolean | undefined {
  try {
    return readRecord(stateDir, SERVER_AGENT_ID) !== null;
  } catch {
    return undefined;
  }
}

export function keepServerAgent(stateDir: string): void {
  const file = presentFile(stateDir);
  try {
    if (fs.existsSync(file) || !hasRecord(stateDir)) return;
    writeFileAtomic(file, "1\n");
    if (hasRecord(stateDir) === false) forgetServerAgent(stateDir);
  } catch {
    return;
  }
}

export function forgetServerAgent(stateDir: string): void {
  fs.rmSync(presentFile(stateDir), { force: true });
}

export function removeAndForget(stateDir: string, id: string): boolean {
  const moved = removeRecord(stateDir, id);
  if (id === SERVER_AGENT_ID) forgetServerAgent(stateDir);
  return moved;
}

export function restoreAndKeep(stateDir: string, id: string): boolean {
  const back = restoreRecord(stateDir, id);
  if (back && id === SERVER_AGENT_ID) keepServerAgent(stateDir);
  return back;
}

export function serverAgentGoneButKept(stateDir: string): boolean {
  return hasRecord(stateDir) === false && fs.existsSync(presentFile(stateDir));
}
