import * as fs from "fs";
import * as path from "path";
import {
  actorLabel,
  WORKSPACE_NAME_RE,
  type Actor,
  type AgentActor,
} from "../sign-in/agent-actor.js";
import type { CliAuditRow, QueuedAuditRow } from "./audit-queue.js";
import { auditVia } from "../test-installs/test-person.js";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { redactSecrets } from "../secrets/redact.js";
import {
  AUDIT_FILE as TRAIL_NAME,
  AUDIT_SET_ASIDE_DIR as SET_ASIDE_DIR,
  AUDIT_SET_ASIDE_MARK as SET_ASIDE_MARK,
} from "./audit-file.js";

export { actorFromHeaders } from "../sign-in/agent-actor.js";

export interface AuditEntry {
  ts: string;
  queued?: true;
  reported?: {
    principal?: string;
    at?: string;
    via?: string;
    uid: number;
    written: string;
  };
  actor: "agent" | "user";
  principal?: string;
  via?: "test-person";
  claimed?: {
    agent?: string;
    workspace?: string;
    client: string;
    clientVersion: string;
    mcpPid: number | null;
    session: string;
  };
  unverified?: true;
  client?: string;
  clientVersion?: string;
  mcpPid?: number | null;
  session?: string;
  agent?: string;
  workspace?: string;
  targetWorkspace?: string;
  verb: string;
  detail: string;
  outcome?: "refused";
  reason?: string;
  addresses?: string[];
  agents?: Record<string, unknown>;
  code?: string;
  target?: string;
  counts?: Record<string, number>;
}

type Sink = (line: string, actor: AgentActor | null) => void;

const RING_MAX = 200;
const ring: AuditEntry[] = [];
let sink: Sink | null = null;

export { AUDIT_FILE, AUDIT_SET_ASIDE_DIR } from "./audit-file.js";
let file: string | null = null;
let fileLines = 0;

export function setAuditFile(f: string | null): void {
  file = f;
  fileLines = 0;
  ring.length = 0;
  if (!f) return;
  let text = "";
  try {
    text = fs.readFileSync(f, "utf-8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  const lines = text.split("\n").filter(Boolean);
  fileLines = lines.length;
  for (const l of lines.slice(-RING_MAX)) {
    try {
      const e = JSON.parse(l) as AuditEntry;
      if (e && typeof e.ts === "string" && typeof e.verb === "string")
        ring.push(e);
    } catch {
      /* empty */
    }
  }
}

function persist(entry: AuditEntry): void {
  if (!file) return;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    if (fileLines + 1 > RING_MAX * 2) {
      writeFileAtomic(
        file,
        ring.map((e) => JSON.stringify(e)).join("\n") + "\n",
        { mode: 0o600 },
      );
      fileLines = ring.length;
      return;
    }
    fs.appendFileSync(file, JSON.stringify(entry) + "\n", { mode: 0o600 });
    fs.chmodSync(file, 0o600);
    fileLines++;
  } catch {
    /* empty */
  }
}

export function setAsideOldTrail(
  stateDir: string,
  now: () => Date = () => new Date(),
): { moved: number } {
  const dir = path.join(stateDir, SET_ASIDE_DIR);
  const mark = path.join(dir, SET_ASIDE_MARK);
  if (fs.lstatSync(mark, { throwIfNoEntry: false })) return { moved: 0 };
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
  const taken = (p: string) => !!fs.lstatSync(p, { throwIfNoEntry: false });
  let moved = 0;
  for (const name of fs.readdirSync(stateDir).sort()) {
    if (name !== TRAIL_NAME && !name.startsWith(`${TRAIL_NAME}.`)) continue;
    const from = path.join(stateDir, name);
    const st = fs.lstatSync(from, { throwIfNoEntry: false });
    if (!st || !(st.isFile() || st.isSymbolicLink())) continue;
    let to = path.join(dir, name);
    for (let n = 1; taken(to); n++) to = path.join(dir, `${name}.${n}`);
    fs.renameSync(from, to);
    moved++;
  }
  writeFileAtomic(
    mark,
    JSON.stringify({ at: now().toISOString(), moved }) + "\n",
    { mode: 0o600 },
  );
  return { moved };
}

export function setAuditSink(fn: Sink | null): void {
  sink = fn;
}

export function actorSuffix(actor: Actor): string {
  return actor ? ` · by ${actorLabel(actor)}` : "";
}

export function recordAction(
  actor: Actor,
  action: {
    verb: string;
    detail: string;
    outcome?: "refused";
    reason?: string;
    addresses?: string[];
    targetWorkspace?: string;
    agents?: Record<string, unknown>;
    code?: string;
    target?: string;
    counts?: Record<string, number>;
    queued?: NonNullable<AuditEntry["reported"]>;
  },
  principal?: string,
): AuditEntry {
  const claim = actor?.unverified ? actor : null;
  const verified = actor && !actor.unverified ? actor : null;
  const via = action.queued ? undefined : auditVia();
  if (action.queued) principal = undefined;
  const built: AuditEntry = {
    ts: new Date().toISOString(),
    actor: verified ? "agent" : "user",
    ...(action.queued
      ? {
          queued: true as const,
          unverified: true as const,
          reported: action.queued,
        }
      : {}),
    ...(principal ? { principal } : {}),
    ...(via ? { via } : {}),
    ...(claim
      ? {
          claimed: {
            ...(claim.agent ? { agent: claim.agent } : {}),
            ...(claim.workspace ? { workspace: claim.workspace } : {}),
            client: claim.client,
            clientVersion: claim.clientVersion,
            mcpPid: claim.mcpPid,
            session: claim.session,
          },
          unverified: true as const,
        }
      : {}),
    ...(verified
      ? {
          client: verified.client,
          clientVersion: verified.clientVersion,
          mcpPid: verified.mcpPid,
          session: verified.session,
          ...(verified.agent ? { agent: verified.agent } : {}),
          ...(verified.workspace ? { workspace: verified.workspace } : {}),
        }
      : {}),
    ...(action.targetWorkspace
      ? { targetWorkspace: action.targetWorkspace }
      : {}),
    verb: action.verb,
    detail: action.detail,
    ...(action.outcome ? { outcome: action.outcome } : {}),
    ...(action.reason ? { reason: clean(action.reason, 300) } : {}),
    ...(action.addresses?.length ? { addresses: action.addresses } : {}),
    ...(action.agents ? { agents: action.agents } : {}),
    ...(action.code ? { code: action.code } : {}),
    ...(action.target ? { target: action.target } : {}),
    ...(action.counts ? { counts: action.counts } : {}),
  };
  const entry = redactAll(built);
  ring.push(entry);
  if (ring.length > RING_MAX) ring.shift();
  persist(entry);
  const mark = entry.outcome === "refused" ? "✗" : "▶";
  const why = entry.reason ? ` — refused: ${entry.reason}` : "";
  const what = entry.addresses
    ? entry.addresses.join(", ")
    : entry.reason && entry.detail === entry.reason
      ? ""
      : entry.detail;
  sink?.(
    `${mark} ${entry.verb}${what ? ` ${what}` : ""}${why}${redactSecrets(actorSuffix(actor))}` +
      (entry.principal && !verified ? ` · as ${entry.principal}` : "") +
      (via ? " · by the test-person path" : "") +
      (action.queued ? " · queued by a process, unverified" : ""),
    actor,
  );
  return entry;
}

export function recordQueuedAuditRow(row: QueuedAuditRow): AuditEntry {
  return recordAction(null, {
    verb: row.verb,
    detail: row.detail,
    ...(row.outcome ? { outcome: row.outcome } : {}),
    ...(row.reason ? { reason: row.reason } : {}),
    queued: { ...row.reported, ...(row.via ? { via: row.via } : {}) },
  });
}

export function recordSentAuditRow(
  actor: Actor,
  row: CliAuditRow,
  principal?: string,
): AuditEntry {
  return recordAction(
    actor,
    {
      verb: row.verb,
      detail: row.detail,
      ...(row.outcome ? { outcome: row.outcome } : {}),
      ...(row.reason ? { reason: row.reason } : {}),
    },
    principal,
  );
}

function redactAll<T>(v: T): T {
  if (typeof v === "string") return redactSecrets(v) as T;
  if (Array.isArray(v)) return v.map((x) => redactAll(x)) as T;
  if (v && typeof v === "object")
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => [k, redactAll(x)]),
    ) as T;
  return v;
}

function clean(v: unknown, max: number): string {
  const line = String(v ?? "").split(/[\r\n]/)[0];
  return [...line]
    .filter((c) => c.charCodeAt(0) >= 0x20 && c.charCodeAt(0) !== 0x7f)
    .join("")
    .slice(0, max);
}

const SAFE_PART = /^[A-Za-z0-9._-]{1,128}$/;
const LIFECYCLE_TOOL = /^service_(up|down|restart)$/;
const MAX_ADDRESSES = 40;

function safeAddress(repo: string, service = ""): string {
  if (!SAFE_PART.test(repo)) return "";
  return service && SAFE_PART.test(service) ? `${repo}/${service}` : repo;
}

function refusedAddresses(report: {
  repo?: unknown;
  service?: unknown;
  targets?: unknown;
}): string[] {
  const out: string[] = [];
  if (typeof report.repo === "string") {
    const a = safeAddress(
      report.repo,
      typeof report.service === "string" ? report.service : "",
    );
    if (a) out.push(a);
  }
  if (Array.isArray(report.targets))
    for (const t of report.targets.slice(0, MAX_ADDRESSES)) {
      if (typeof t !== "string") continue;
      const slash = t.lastIndexOf("/");
      const a =
        slash > 0
          ? safeAddress(t.slice(0, slash), t.slice(slash + 1))
          : safeAddress(t);
      if (a && !out.includes(a)) out.push(a);
    }
  return out;
}

export function recordAgentRefusal(
  actor: Actor,
  report: {
    tool?: unknown;
    repo?: unknown;
    service?: unknown;
    targets?: unknown;
    reason?: unknown;
  },
  principal?: string,
): AuditEntry {
  const tool = clean(report.tool, 64).replace(/[^A-Za-z0-9_]/g, "") || "tool";
  const repo = typeof report.repo === "string" ? report.repo : "";
  const service = typeof report.service === "string" ? report.service : "";
  const lifecycle = LIFECYCLE_TOOL.exec(tool);
  const reason = clean(report.reason, 300) || "refused";
  if (lifecycle && SAFE_PART.test(repo)) {
    const address =
      service && SAFE_PART.test(service) ? `${repo}/${service}` : repo;
    return recordAction(
      actor,
      {
        verb: "exec",
        detail: `${address} ${lifecycle[1]} (local)`,
        outcome: "refused",
        reason,
      },
      principal,
    );
  }
  return recordAction(
    actor,
    {
      verb: tool,
      detail: reason,
      outcome: "refused",
      reason,
      addresses: refusedAddresses(report),
    },
    principal,
  );
}

export function recordCrossWorkspace(
  actor: Actor,
  report: { tool?: unknown; crossWorkspace?: unknown },
  principal?: string,
): AuditEntry | null {
  if (!actor?.agent || !actor.workspace) return null;
  const target =
    typeof report.crossWorkspace === "string" ? report.crossWorkspace : "";
  if (!WORKSPACE_NAME_RE.test(target) || target === actor.workspace)
    return null;
  const tool = clean(report.tool, 64).replace(/[^A-Za-z0-9_]/g, "") || "tool";
  return recordAction(
    actor,
    {
      verb: tool,
      detail: `in project ${target}, under a grant to ${actor.agent} of project ${actor.workspace}`,
      targetWorkspace: target,
    },
    principal,
  );
}

export function repoAtPath(
  p: unknown,
  repos: readonly { repoName: string; repoPath: string }[],
): string | null {
  if (typeof p !== "string" || p.length > 4096 || !path.isAbsolute(p))
    return null;
  const target = path.resolve(p);
  let best: { repoName: string; depth: number } | null = null;
  for (const r of repos) {
    if (!r.repoPath || !path.isAbsolute(r.repoPath)) continue;
    const root = path.resolve(r.repoPath);
    if (target !== root && !target.startsWith(root + path.sep)) continue;
    if (!best || root.length > best.depth)
      best = { repoName: r.repoName, depth: root.length };
  }
  return best && SAFE_PART.test(best.repoName) ? best.repoName : null;
}

export function recentActions(): AuditEntry[] {
  return ring.slice();
}
