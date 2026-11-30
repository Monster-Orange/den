import { agentSeenSubject, seenMarks } from "../seen-mark.js";
import { randomBytes } from "crypto";
import * as fs from "fs";
import * as path from "path";
import { WORKSPACE_NAME_RE } from "../../sign-in/agent-actor.js";
import type { SessionRef } from "../../sessions/types.js";
import type { RotationEntry } from "./rotation.js";
import {
  backfillConversations,
  isCurrent,
  nextConversations,
  parseConversations,
  type ConversationEntry,
} from "./conversation-history.js";
import type { PermissionIntent } from "./permissions.js";
import { keepUnreadable, readKept } from "../state-backup.js";
import { writeFileAtomic } from "../atomic-write.js";

export interface AgentRecord {
  id: string;
  persona: string;
  personaOrigin?: string;
  personaHash?: string;
  runtime: string;
  model?: string;
  subagents?: { model?: string; from: "persona" | "org" | "default" };
  skillPackDirs?: string[];
  workspace: string;
  cwd: string;
  project?: string;
  repo?: string;
  subpath?: string;
  session: SessionRef;
  sessionName: string;
  startedAt: string;
  stoppedAt?: string;
  resumedAt?: string;
  denVersion?: string;
  resumeToken?: string;
  recordId?: string;
  broughtInAt?: string;
  outside?: boolean;
  testBed?: true;
  launched?: boolean;
  grants?: string[];
  signIn?: { id: string; label: string };
  envHold?: { applied: boolean; legacy?: true };
  sandbox?:
    | { applied: true; tool?: string }
    | { applied: false; legacy?: true; reason?: string };
  endedAt?: string;
  exitCode?: number;
  sessionTmp?: string;
  interruptedAt?: string;
  restartFailed?: { at: string; why: string; relaunchTried?: boolean };
  unaskedExit?: { at: string; session: string; code: number; back?: boolean };
  trustAsked?: string;
  trustDeclined?: string;
  outcome?: AgentOutcome;
  usage?: AgentUsage;
  rotations?: RotationEntry[];
  displayName?: string;
  displayNameAt?: string;
  resumeOnRestart?: boolean;
  peerName?: string;
  version?: string;
  permission?: PermissionIntent;
  startedIn?: PermissionIntent;
  allow?: string[];
  overrides?: Override[];
  personaChanges?: PersonaChange[];
  pendingPersona?: { to: string; since: string; by?: string };
}

export interface PersonaChange {
  from: string;
  to: string;
  at: string;
  by?: string;
}

export type Override = "runtime" | "model" | "version" | "permission" | "allow";
export const OVERRIDES: readonly Override[] = [
  "runtime",
  "model",
  "version",
  "permission",
  "allow",
];

export const MAX_DISPLAY_NAME = 40;

export function checkDisplayName(v: unknown): string | null {
  if (v === null) return null;
  if (typeof v !== "string") throw new Error("name must be a string, or null");
  const name = v.trim();
  if (!name) return null;
  if ([...name].length > MAX_DISPLAY_NAME)
    throw new Error(`name must be at most ${MAX_DISPLAY_NAME} characters`);
  if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(name))
    throw new Error("name can't have control characters");
  return name;
}

export interface AgentOutcome {
  prOpened?: string;
  prMerged?: boolean;
  prMergeConfirmed?: string;
  testsGreen?: boolean;
  wallClockMs?: number;
}

export interface AgentUsage {
  calls: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  compactions: number;
}

export const AGENT_ID_RE = WORKSPACE_NAME_RE;

export function nameSlug(name: string): string | null {
  const s = name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9._-]/g, "")
    .replace(/-{2,}/g, "-")
    .replace(/^[^a-z0-9]+/, "")
    .slice(0, 64)
    .replace(/[-._]+$/, "");
  return s && AGENT_ID_RE.test(s) ? s : null;
}

export function agentsDir(stateDir: string): string {
  return path.join(stateDir, "agents");
}

export function agentFilesDir(stateDir: string, id: string): string {
  return path.join(stateDir, "agent-files", id);
}

function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
}

export function writePrivate(file: string, content: string): void {
  ensureDir(path.dirname(file));
  writeFileAtomic(file, content, { mode: 0o600 });
}

function recordFile(stateDir: string, id: string): string {
  if (!AGENT_ID_RE.test(id)) throw new Error(`"${id}" is not an agent id`);
  return path.join(agentsDir(stateDir), `${id}.json`);
}

export function writeRecord(stateDir: string, rec: AgentRecord): void {
  keepConversations(stateDir, rec);
  const file = recordFile(stateDir, rec.id);
  const recordId = rec.recordId ?? keptRecordId(file);
  writePrivate(
    file,
    JSON.stringify(recordId ? { ...rec, recordId } : rec, null, 2) + "\n",
  );
}

function keptRecordId(file: string): string | undefined {
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf-8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === "ENOENT")
      return randomBytes(12).toString("hex");
    throw e;
  }
  try {
    const v = (JSON.parse(raw) as { recordId?: unknown })?.recordId;
    return typeof v === "string" && v ? v : undefined;
  } catch {
    return undefined;
  }
}

export function conversationsFile(stateDir: string, id: string): string {
  return path.join(agentFilesDir(stateDir, id), "conversations.json");
}

function readStoredConversations(
  stateDir: string,
  id: string,
): ConversationEntry[] | null {
  try {
    return parseConversations(
      JSON.parse(fs.readFileSync(conversationsFile(stateDir, id), "utf-8")),
    );
  } catch {
    return null;
  }
}

export function readConversations(
  stateDir: string,
  rec: AgentRecord,
): ConversationEntry[] {
  return (
    readStoredConversations(stateDir, rec.id) ?? backfillConversations(rec)
  );
}

function keepConversations(stateDir: string, rec: AgentRecord): void {
  const stored = readStoredConversations(stateDir, rec.id);
  const known = fs.existsSync(recordFile(stateDir, rec.id));
  if (known && stored && isCurrent(stored, rec.resumeToken)) return;
  let prev: AgentRecord | null = null;
  try {
    prev = readRecord(stateDir, rec.id);
  } catch {
    prev = null;
  }
  const list = nextConversations(stored, prev, rec, new Date().toISOString());
  if (list)
    writePrivate(
      conversationsFile(stateDir, rec.id),
      JSON.stringify(list, null, 2) + "\n",
    );
}

export function readRecord(stateDir: string, id: string): AgentRecord | null {
  if (!AGENT_ID_RE.test(id)) return null;
  const file = recordFile(stateDir, id);
  let text: string;
  try {
    text = fs.readFileSync(file, "utf-8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
  try {
    return JSON.parse(text) as AgentRecord;
  } catch (e) {
    keepUnreadable(stateDir, file, (e as Error).message);
    return null;
  }
}

export function recordKeptUnreadable(stateDir: string, id: string): boolean {
  if (!AGENT_ID_RE.test(id)) return false;
  const rel = path
    .relative(stateDir, recordFile(stateDir, id))
    .split(path.sep)
    .join("/");
  return readKept(stateDir).some((k) => k.file === rel);
}

export function agentIdTaken(stateDir: string, id: string): boolean {
  if (!AGENT_ID_RE.test(id)) return false;
  if (readRecord(stateDir, id)) return true;
  if (fs.existsSync(recordFile(stateDir, id))) return true;
  return recordKeptUnreadable(stateDir, id);
}

export function removedDir(stateDir: string): string {
  return path.join(stateDir, "removed-agents");
}

export const UNDO_KEEP_MS = 60 * 60 * 1000;

export function removeRecord(stateDir: string, id: string): boolean {
  const from = recordFile(stateDir, id);
  if (!fs.existsSync(from)) return false;
  ensureDir(removedDir(stateDir));
  const to = path.join(removedDir(stateDir), `${id}.json`);
  fs.renameSync(from, to);
  const now = new Date();
  fs.utimesSync(to, now, now);
  return true;
}

export function restoreRecord(stateDir: string, id: string): boolean {
  if (!AGENT_ID_RE.test(id)) return false;
  const from = path.join(removedDir(stateDir), `${id}.json`);
  const to = recordFile(stateDir, id);
  if (!fs.existsSync(from) || fs.existsSync(to)) return false;
  ensureDir(agentsDir(stateDir));
  fs.renameSync(from, to);
  return true;
}

export function purgeRemoved(
  stateDir: string,
  keepMs = UNDO_KEEP_MS,
  now = Date.now(),
): void {
  let names: string[];
  try {
    names = fs.readdirSync(removedDir(stateDir));
  } catch {
    return;
  }
  for (const n of names) {
    if (!n.endsWith(".json") || !AGENT_ID_RE.test(n.slice(0, -5))) continue;
    const f = path.join(removedDir(stateDir), n);
    try {
      if (now - fs.statSync(f).mtimeMs > keepMs) {
        fs.unlinkSync(f);
        try {
          seenMarks(stateDir).forget(agentSeenSubject(n.slice(0, -5)));
        } catch {
          /* empty */
        }
      }
    } catch {
      /* empty */
    }
  }
}

function isRecord(rec: unknown, id: string): rec is AgentRecord {
  const r = rec as Partial<AgentRecord> | null;
  return (
    !!r &&
    typeof r === "object" &&
    r.id === id &&
    !!r.session &&
    typeof r.session === "object"
  );
}

export function listRecords(stateDir: string): AgentRecord[] {
  let names: string[];
  try {
    names = fs.readdirSync(agentsDir(stateDir));
  } catch {
    return [];
  }
  const out: AgentRecord[] = [];
  for (const n of names.sort()) {
    if (!n.endsWith(".json")) continue;
    const id = n.slice(0, -".json".length);
    const rec = readRecord(stateDir, id);
    if (rec && isRecord(rec, id)) out.push(rec);
  }
  return out;
}

export function listRemovedRecords(stateDir: string): AgentRecord[] {
  let names: string[];
  try {
    names = fs.readdirSync(removedDir(stateDir));
  } catch {
    return [];
  }
  const out: AgentRecord[] = [];
  for (const n of names.sort()) {
    if (!n.endsWith(".json")) continue;
    const id = n.slice(0, -".json".length);
    if (!AGENT_ID_RE.test(id)) continue;
    try {
      const rec = JSON.parse(
        fs.readFileSync(path.join(removedDir(stateDir), n), "utf-8"),
      ) as AgentRecord;
      if (isRecord(rec, id)) out.push(rec);
    } catch {
      /* empty */
    }
  }
  return out;
}

export function writeRuntimeFiles(
  dir: string,
  files: Record<string, string> | undefined,
): void {
  for (const [file, content] of Object.entries(files ?? {})) {
    const abs = path.resolve(file);
    if (!abs.startsWith(path.resolve(dir) + path.sep))
      throw new Error(`a runtime file must be inside ${dir}: ${file}`);
    writePrivate(abs, content);
  }
}

export function agentGone(
  stateDir: string,
  id: string,
): "agent_removed" | "agent_unreadable" | null {
  if (readRecord(stateDir, id)) return null;
  return recordKeptUnreadable(stateDir, id)
    ? "agent_unreadable"
    : "agent_removed";
}

export function freeAgentId(stateDir: string, stem: string): string | null {
  for (let n = 2; n < 1000; n++) {
    const id = `${stem}-${n}`;
    if (!agentIdTaken(stateDir, id)) return id;
  }
  return null;
}
