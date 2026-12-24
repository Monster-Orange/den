import { createHmac, timingSafeEqual } from "crypto";
import * as fs from "fs";
import * as path from "path";
import { AGENT_ACTOR_RE } from "../sign-in/agent-actor.js";
import { readRecord } from "../shared/agents/records.js";
import { isServerScope } from "../shared/agents/server-agent.js";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { WEB_SECRET_FILE } from "../sign-in/web-secret.js";

export const OPERATOR_PRINCIPAL = "test:operator";
export const OPERATOR_LABEL = "test operator";
export const CREATION_RECORD_FILE = "test-install.created";
export const CREATION_PENDING = "pending";

const SEAL_CONTEXT = "den-test-created-v1:";
const RECORD_RE = /^v1\.(\d{1,15})\.([A-Za-z0-9_-]{43})$/;

export function creationRecordPath(stateDir: string): string {
  return path.join(stateDir, CREATION_RECORD_FILE);
}

export function stateDirIsEmpty(stateDir: string): boolean {
  try {
    const st = fs.lstatSync(stateDir);
    if (!st.isDirectory()) return false;
    return fs.readdirSync(stateDir).length === 0;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT";
  }
}

function realOrResolved(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

export function claimAtBirth(o: {
  stateDir: string;
  defaultStateDir: string;
  launchFlag: boolean;
  cli?: string;
}): boolean {
  if (!o.launchFlag) return false;
  if (realOrResolved(o.stateDir) === realOrResolved(o.defaultStateDir))
    return false;
  try {
    try {
      const st = fs.lstatSync(o.stateDir);
      if (!st.isDirectory()) return false;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") return false;
    }
    try {
      fs.lstatSync(path.join(o.stateDir, WEB_SECRET_FILE));
      return false;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") return false;
    }
    if (!onlyLauncherFiles(o.stateDir, o.cli)) return false;
    fs.mkdirSync(o.stateDir, { recursive: true, mode: 0o700 });
    const f = creationRecordPath(o.stateDir);
    try {
      writeFileAtomic(f, `${CREATION_PENDING}\n`, {
        exclusive: true,
        mode: 0o600,
      });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") return false;
      const st = fs.lstatSync(f);
      if (!st.isFile() || (st.mode & 0o077) !== 0) return false;
      if (fs.readFileSync(f, "utf-8").trim() !== CREATION_PENDING) return false;
    }
    return !fs.lstatSync(o.stateDir).isSymbolicLink();
  } catch {
    return false;
  }
}

function folderOf(p: string, names: readonly string[]): boolean {
  const st = fs.lstatSync(p);
  if (!st.isDirectory()) return false;
  const have = fs.readdirSync(p).sort();
  return have.length === names.length && have.every((n, i) => n === names[i]);
}

const WEB_UP_FILES = ["web.json", "setting-changes.json"];

function onlyLauncherFiles(stateDir: string, cli: string | undefined): boolean {
  let top: string[];
  try {
    top = fs.readdirSync(stateDir);
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT";
  }
  for (const n of top) {
    if (n === CREATION_RECORD_FILE) continue;
    if (WEB_UP_FILES.includes(n)) {
      if (!fs.lstatSync(path.join(stateDir, n)).isFile()) return false;
      continue;
    }
    if (n !== "logs" || !cli) return false;
    const logs = path.join(stateDir, "logs");
    const own = path.join(logs, cli);
    if (!folderOf(logs, [cli]) || !folderOf(own, ["web.log"])) return false;
    if (!fs.lstatSync(path.join(own, "web.log")).isFile()) return false;
  }
  return true;
}

export function birthClaim(o: {
  stateDir: string;
  defaultStateDir: string;
  launchFlag: boolean;
  cli?: string;
}): boolean {
  if (claimAtBirth(o)) return true;
  dropPendingRecord(o.stateDir);
  return false;
}

function sealOf(stateDir: string, createdAt: string, secret: Buffer): Buffer {
  return createHmac("sha256", secret)
    .update(`${SEAL_CONTEXT}${realOrResolved(stateDir)}:${createdAt}`)
    .digest();
}

export function writeCreationRecord(
  stateDir: string,
  secret: Buffer,
  now: number = Date.now(),
): void {
  const at = String(now);
  const f = creationRecordPath(stateDir);
  writeFileAtomic(
    f,
    `v1.${at}.${sealOf(stateDir, at, secret).toString("base64url")}\n`,
    { mode: 0o600 },
  );
}

export function dropPendingRecord(stateDir: string): void {
  try {
    const f = creationRecordPath(stateDir);
    if (fs.readFileSync(f, "utf-8").trim() === CREATION_PENDING)
      fs.rmSync(f, { force: true });
  } catch {
    /* empty */
  }
}

export function verifiedCreationRecord(
  stateDir: string,
  secret: Buffer | null,
): boolean {
  if (!secret) return false;
  try {
    const f = creationRecordPath(stateDir);
    const st = fs.lstatSync(f);
    if (!st.isFile() || (st.mode & 0o077) !== 0) return false;
    const m = RECORD_RE.exec(fs.readFileSync(f, "utf-8").trim());
    if (!m) return false;
    const given = Buffer.from(m[2], "base64url");
    const want = sealOf(stateDir, m[1], secret);
    return given.length === want.length && timingSafeEqual(given, want);
  } catch {
    return false;
  }
}

export type OperatorAct =
  | "terminal-start"
  | "terminal-attach"
  | "terminal-close"
  | "agent-say"
  | "agent-relaunch"
  | "agent-restart"
  | "agents-restart-stale"
  | "approval-allow"
  | "setting-undo";

const ACTS: readonly [OperatorAct, string, RegExp][] = [
  ["terminal-start", "POST", /^\/api\/workspaces\/[^/]+\/sessions$/],
  ["terminal-attach", "GET", /^\/api\/sessions\/[^/]+\/io$/],
  ["terminal-close", "POST", /^\/api\/sessions\/[^/]+\/close$/],
  ["agent-say", "POST", /^\/api\/workspaces\/[^/]+\/agents\/[^/]+\/say$/],
  [
    "agent-relaunch",
    "POST",
    /^\/api\/workspaces\/[^/]+\/agents\/[^/]+\/relaunch$/,
  ],
  [
    "agent-restart",
    "POST",
    /^\/api\/workspaces\/[^/]+\/agents\/[^/]+\/restart$/,
  ],
  ["agents-restart-stale", "POST", /^\/api\/agents\/restart-stale$/],
  ["approval-allow", "POST", /^\/api\/approvals\/[A-Za-z0-9_-]{16}\/decide$/],
  ["setting-undo", "POST", /^\/api\/settings\/undo$/],
];

export function testBedOnly<T extends { id: string; workspace: string }>(
  list: readonly T[],
  isTestBed: (a: T) => boolean,
): T[] {
  return list.filter((a) => !isServerScope(a.workspace) && isTestBed(a));
}

export const OPERATOR_HELD_ACTIONS: readonly string[] = ["setting_change"];

export const OPERATOR_REFUSALS: Readonly<Record<string, string>> = {
  operator_allow_only: "The test operator may only Allow.",
  operator_action_not_allowed:
    "The test operator may Allow only a routine setting change: this one is the person's.",
  operator_not_test_bed:
    "The test operator may Allow only what a test bed's own agent asked for.",
};

export function testBedAsker(stateDir: string, actor: string): boolean {
  if (!AGENT_ACTOR_RE.test(actor)) return false;
  try {
    return readRecord(stateDir, actor.slice("agent:".length))?.testBed === true;
  } catch {
    return false;
  }
}

export function operatorAct(
  method: string,
  pathname: string,
): OperatorAct | null {
  const m = method.toUpperCase();
  for (const [act, am, re] of ACTS)
    if (am === m && re.test(pathname)) return act;
  return null;
}

export function operatorShellTarget(pathname: string): string | null {
  const m = /^\/api\/sessions\/([^/]+)\/(?:io|close)$/.exec(pathname);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return null;
  }
}

const OWN_SHELLS = new Set<string>();
export function rememberOperatorShell(hostId: string): void {
  if (hostId) OWN_SHELLS.add(hostId);
}
export function isOperatorShell(hostId: string): boolean {
  return OWN_SHELLS.has(hostId);
}
export function forgetOperatorShell(hostId: string): void {
  OWN_SHELLS.delete(hostId);
}

export const OPERATOR_STUB_SCRIPT =
  'process.stdin.on("data",(b)=>process.stdout.write(b));' +
  'process.stdin.on("end",()=>process.exit(0));';

export function operatorStubArgv(): string[] {
  return [process.execPath, "-e", OPERATOR_STUB_SCRIPT];
}

export function operatorStubEnv(): Record<string, string> {
  return { TERM: "xterm-256color" };
}

export type OperatorRefusal =
  | "not_an_act"
  | "not_operator_install"
  | "not_loopback"
  | "forwarded"
  | "not_own_shell"
  | "server_agent";

export function operatorRefusal(o: {
  operatorInstall: boolean;
  via: "loopback" | "edge" | "lan";
  beyond: boolean;
  method: string;
  pathname: string;
  forwarded?: boolean;
  edgeLocal?: boolean;
  ownShell?: (key: string) => boolean;
}): OperatorRefusal | null {
  const act = operatorAct(o.method, o.pathname);
  if (!act) return "not_an_act";
  if (!o.operatorInstall) return "not_operator_install";
  const ownEdge =
    (act === "terminal-attach" || act === "terminal-close") &&
    o.via === "edge" &&
    !o.beyond &&
    o.edgeLocal === true;
  if (!ownEdge) {
    if (o.via !== "loopback" || o.beyond) return "not_loopback";
    if (o.forwarded) return "forwarded";
  }
  if (
    act === "agent-say" ||
    act === "agent-relaunch" ||
    act === "agent-restart"
  ) {
    const ws = /^\/api\/workspaces\/([^/]+)\//.exec(o.pathname)?.[1] ?? "";
    let name = ws;
    try {
      name = decodeURIComponent(ws);
    } catch {
      return "server_agent";
    }
    if (isServerScope(name)) return "server_agent";
  }
  if (act === "terminal-attach" || act === "terminal-close") {
    const t = operatorShellTarget(o.pathname);
    if (!t || !(o.ownShell ?? isOperatorShell)(t)) return "not_own_shell";
  }
  return null;
}

export function hasForwardingHeaders(
  headers: Record<string, string | string[] | undefined>,
): boolean {
  return Object.keys(headers).some((k) => {
    const h = k.toLowerCase();
    return h === "forwarded" || h === "via" || h.startsWith("x-forwarded-");
  });
}
