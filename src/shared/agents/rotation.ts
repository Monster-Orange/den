import * as fs from "fs";
import * as path from "path";
import { isTimeZone } from "../time-zone.js";
import { checkHandoff } from "./handoff.js";
import { agentFilesDir, writePrivate, type AgentRecord } from "./records.js";

export const ROTATION_FILE = "rotation.json";
export const HANDOFF_FILE = "handoff.md";
export const HANDOFFS_DIR = "handoffs";

export type RotateReason = "compactions" | "pr-merged" | "context" | "daily";

const isStandingTrigger = (due: RotateReason | undefined): boolean =>
  due === "context" || due === "daily";

export type RelaunchReason = RotateReason | "manual" | "resume_failed";

export interface RotationState {
  conversation?: string;
  compactions: number;
  after: number;
  lastCompactAt?: string;
  lastTrigger?: string;
  pendingTrigger?: string;
  due?: RotateReason;
  dueAt?: string;
  asked?: number;
  askedAt?: string;
  fellBack?: boolean;
  relaunchWanted?: boolean;
  waitingSince?: string;
  waitingOn?: number;
  leftRunning?: LeftRunning[];
  leftAsked?: boolean;
  resumedByPerson?: boolean;
  resumeBase?: number;
}

export interface LeftRunning {
  kind: "helper" | "job";
  id: string;
  what: string;
  branch?: string;
}

const LEFT_ID = /^[A-Za-z0-9_-]{1,128}$/;
const LEFT_MAX = 500;

export function helperHandoffFile(filesDir: string, id: string): string {
  const safe = id.replace(/[^A-Za-z0-9_-]/g, "-");
  return path.join(filesDir, HANDOFFS_DIR, `helper-${safe}.md`);
}

function namesId(text: string, id: string): boolean {
  const esc = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^A-Za-z0-9_-])${esc}($|[^A-Za-z0-9_-])`).test(text);
}

function leftOf(v: unknown): LeftRunning[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: LeftRunning[] = [];
  for (const x of v.slice(0, LEFT_MAX)) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    if (o.kind !== "helper" && o.kind !== "job") continue;
    if (typeof o.id !== "string" || !LEFT_ID.test(o.id)) continue;
    out.push({
      kind: o.kind,
      id: o.id,
      what: typeof o.what === "string" ? o.what.slice(0, 200) : "",
      ...(typeof o.branch === "string" && o.branch
        ? { branch: o.branch.slice(0, 200) }
        : {}),
    });
  }
  return out.length ? out : undefined;
}

function leftName(l: LeftRunning): string {
  return l.kind === "helper"
    ? `helper ${l.id} (${l.what || "a background helper"})`
    : `job ${l.id} (${l.what || "a background shell"})`;
}

export interface RotateSettings {
  afterCompactions: number;
  standing: boolean;
}

export const DEFAULT_ROTATE: RotateSettings = {
  afterCompactions: 3,
  standing: true,
};

export interface RotationEntry {
  at: string;
  reason: RelaunchReason;
  compactions: number;
  conversation?: string;
  next?: string;
  auto?: boolean;
}

export function rotateAfter(
  settings: RotateSettings,
  persona: { standing?: boolean },
): number {
  if (persona.standing && !settings.standing) return 0;
  return settings.afterCompactions;
}

export const rotationFile = (filesDir: string) =>
  path.join(filesDir, ROTATION_FILE);
export const handoffFile = (filesDir: string) =>
  path.join(filesDir, HANDOFF_FILE);

const count = (v: unknown) =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : 0;

export function readRotation(filesDir: string): RotationState | null {
  let v: unknown;
  try {
    v = JSON.parse(fs.readFileSync(rotationFile(filesDir), "utf-8"));
  } catch {
    return null;
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const s: RotationState = {
    compactions: count(o.compactions),
    after: count(o.after),
  };
  if (typeof o.conversation === "string") s.conversation = o.conversation;
  if (typeof o.lastCompactAt === "string") s.lastCompactAt = o.lastCompactAt;
  if (typeof o.lastTrigger === "string") s.lastTrigger = o.lastTrigger;
  if (typeof o.pendingTrigger === "string") s.pendingTrigger = o.pendingTrigger;
  if (
    o.due === "compactions" ||
    o.due === "pr-merged" ||
    o.due === "context" ||
    o.due === "daily"
  )
    s.due = o.due;
  if (typeof o.dueAt === "string") s.dueAt = o.dueAt;
  if (count(o.asked)) s.asked = count(o.asked);
  if (typeof o.askedAt === "string") s.askedAt = o.askedAt;
  if (o.fellBack === true) s.fellBack = true;
  if (o.relaunchWanted === true) s.relaunchWanted = true;
  if (typeof o.waitingSince === "string") s.waitingSince = o.waitingSince;
  if (count(o.waitingOn)) s.waitingOn = count(o.waitingOn);
  if (o.leftAsked === true) s.leftAsked = true;
  if (o.resumedByPerson === true) s.resumedByPerson = true;
  if (count(o.resumeBase)) s.resumeBase = count(o.resumeBase);
  const left = leftOf(o.leftRunning);
  if (left) s.leftRunning = left;
  return s;
}

export function noteWaiting(
  filesDir: string,
  now: Date,
  running: number,
): number {
  const s = readRotation(filesDir);
  if (!s) return now.getTime();
  const at = s.waitingSince ? Date.parse(s.waitingSince) : Number.NaN;
  const since = Number.isFinite(at) ? at : now.getTime();
  if (since !== at || s.waitingOn !== running)
    writeRotation(filesDir, {
      ...s,
      waitingSince: new Date(since).toISOString(),
      waitingOn: running,
    });
  return since;
}

export function noteLeftRunning(
  filesDir: string,
  left: LeftRunning[],
): boolean {
  const s = readRotation(filesDir);
  if (!s) return false;
  const kept = leftOf(left);
  const ids = (l?: LeftRunning[]) => (l ?? []).map((x) => x.id).join("\n");
  const next: RotationState = { ...s };
  if (kept) next.leftRunning = kept;
  else delete next.leftRunning;
  if (ids(kept) !== ids(s.leftRunning)) delete next.leftAsked;
  writeRotation(filesDir, next);
  return Boolean(kept) && !next.leftAsked;
}

export function noteLeftAsked(filesDir: string): void {
  const s = readRotation(filesDir);
  if (s) writeRotation(filesDir, { ...s, leftAsked: true });
}

export function clearWaiting(filesDir: string): void {
  const s = readRotation(filesDir);
  if (!s || (!s.waitingSince && !s.leftRunning)) return;
  const next: RotationState = { ...s };
  delete next.waitingSince;
  delete next.waitingOn;
  delete next.leftRunning;
  delete next.leftAsked;
  writeRotation(filesDir, next);
}

export function leftRunningProblems(
  filesDir: string,
  text: string,
  left: readonly LeftRunning[],
): string[] {
  const problems: string[] = [];
  for (const l of left) {
    if (!namesId(text, l.id))
      problems.push(
        `It leaves out ${leftName(l)}, still running when this conversation ended. List it: what it was doing, its branch, and its handoff file.`,
      );
    if (
      l.kind === "helper" &&
      !fs.existsSync(helperHandoffFile(filesDir, l.id))
    )
      problems.push(
        `Helper ${l.id} has no handoff of its own yet. Write it to ${helperHandoffFile(filesDir, l.id)}.`,
      );
  }
  return problems;
}

export function writeRotation(filesDir: string, s: RotationState): void {
  writePrivate(rotationFile(filesDir), JSON.stringify(s, null, 2) + "\n");
}

export function launchRotation(
  filesDir: string,
  conversation: string | undefined,
  after: number,
): RotationState {
  const prev = readRotation(filesDir);
  const same =
    prev && conversation !== undefined && prev.conversation === conversation;
  const s: RotationState = same
    ? { ...prev, after }
    : {
        ...(conversation !== undefined ? { conversation } : {}),
        compactions: 0,
        after,
      };
  if (after === 0 && !isStandingTrigger(s.due)) {
    delete s.due;
    delete s.dueAt;
  }
  writeRotation(filesDir, s);
  return s;
}

export function countAgain(filesDir: string): void {
  const s = readRotation(filesDir);
  if (!s) return;
  if (fs.existsSync(handoffFile(filesDir)))
    archiveHandoff(
      filesDir,
      `${new Date().toISOString().replace(/[:.]/g, "-")}-${s.conversation ?? "conversation"}`,
    );
  writeRotation(filesDir, {
    ...(s.conversation !== undefined ? { conversation: s.conversation } : {}),
    compactions: 0,
    after: s.after,
    resumedByPerson: true,
  });
}

export function noteCompaction(
  filesDir: string,
  input: unknown,
  after: number,
  now: Date = new Date(),
): RotationState {
  const i = (input && typeof input === "object" ? input : {}) as Record<
    string,
    unknown
  >;
  const conversation =
    typeof i.session_id === "string" && i.session_id ? i.session_id : undefined;
  const prev = readRotation(filesDir);
  const fresh =
    !prev ||
    (conversation !== undefined &&
      prev.conversation !== undefined &&
      prev.conversation !== conversation);
  const s: RotationState = fresh
    ? { compactions: 0, after }
    : { ...prev, after };
  if (conversation !== undefined) s.conversation = conversation;
  s.compactions += 1;
  s.lastCompactAt = now.toISOString();
  const trigger =
    typeof i.trigger === "string"
      ? i.trigger
      : fresh
        ? undefined
        : prev?.pendingTrigger;
  if (trigger) s.lastTrigger = trigger.slice(0, 20);
  delete s.pendingTrigger;
  if (after > 0 && s.compactions >= after && !s.due) {
    s.due = "compactions";
    s.dueAt = now.toISOString();
  }
  writeRotation(filesDir, s);
  return s;
}

export function notePendingCompaction(
  filesDir: string,
  conversation: string | undefined,
  trigger: unknown,
  after: number,
): void {
  if (typeof trigger !== "string") return;
  const prev = readRotation(filesDir);
  if (prev?.conversation && conversation && prev.conversation !== conversation)
    return;
  writeRotation(filesDir, {
    ...(prev ?? { compactions: 0, after }),
    ...(conversation ? { conversation } : {}),
    pendingTrigger: trigger.slice(0, 20),
  });
}

export function markDue(
  filesDir: string,
  reason: RotateReason,
  conversation?: string,
  now: Date = new Date(),
): boolean {
  const s = readRotation(filesDir);
  if (!s || s.due || (s.after === 0 && !isStandingTrigger(reason)))
    return false;
  if (reason === "pr-merged" && s.resumedByPerson) return false;
  if (conversation && s.conversation && s.conversation !== conversation)
    return false;
  writeRotation(filesDir, { ...s, due: reason, dueAt: now.toISOString() });
  return true;
}

export function keepConversation(filesDir: string): boolean {
  const s = readRotation(filesDir);
  if (!s) return false;
  writeRotation(filesDir, {
    ...(s.conversation ? { conversation: s.conversation } : {}),
    compactions: 0,
    after: s.after,
  });
  return true;
}

export function noteAsked(
  filesDir: string,
  now: Date = new Date(),
  relaunch = false,
): RotationState | null {
  const s = readRotation(filesDir);
  if (!s) return null;
  const next: RotationState = {
    ...s,
    asked: (s.asked ?? 0) + 1,
    askedAt: now.toISOString(),
    ...(relaunch ? { relaunchWanted: true } : {}),
  };
  writeRotation(filesDir, next);
  return next;
}

export function noteFellBack(filesDir: string): void {
  const s = readRotation(filesDir);
  if (s && !s.fellBack) writeRotation(filesDir, { ...s, fellBack: true });
}

export function syncAfter(filesDir: string, after: number): void {
  const s = readRotation(filesDir);
  if (s && s.after !== after) writeRotation(filesDir, { ...s, after });
}

export function clearDue(filesDir: string, reason: RotateReason): boolean {
  const s = readRotation(filesDir);
  if (!s || s.due !== reason) return false;
  const { due: _d, dueAt: _a, ...rest } = s;
  writeRotation(filesDir, rest);
  return true;
}

export interface StandingTriggerInput {
  tokens: number;
  startTokens?: number;
  afterContextTokens: number;
  dailyHour: number;
  now: Date;
  timeZone?: string;
  sessionStartedAt?: string;
}

function lastHourMark(now: Date, hour: number, timeZone?: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    ...(timeZone && isTimeZone(timeZone) ? { timeZone } : {}),
  }).formatToParts(now);
  const num = (t: string) =>
    Number(parts.find((p) => p.type === t)?.value ?? "0");
  const since = ((num("hour") - hour + 24) % 24) * 60 + num("minute");
  const floored = Math.floor(now.getTime() / 60000) * 60000;
  return floored - since * 60000;
}

export const CONTEXT_GROWTH_TOKENS = 50_000;

export function standingTriggerDue(
  s: RotationState | null,
  i: StandingTriggerInput,
): RotateReason | undefined {
  if (!s) return undefined;
  if (
    i.afterContextTokens > 0 &&
    i.tokens > i.afterContextTokens &&
    i.tokens >= (i.startTokens ?? 0) + CONTEXT_GROWTH_TOKENS
  )
    return "context";
  if (i.dailyHour >= 0 && i.sessionStartedAt) {
    const started = Date.parse(i.sessionStartedAt);
    if (
      Number.isFinite(started) &&
      lastHourMark(i.now, i.dailyHour, i.timeZone) > started
    )
      return "daily";
  }
  return undefined;
}

export function dueFor(
  s: RotationState | null,
  conversation?: string,
): RotateReason | undefined {
  if (!s || (s.after === 0 && !isStandingTrigger(s.due))) return undefined;
  if (conversation && s.conversation && s.conversation !== conversation)
    return undefined;
  if (s.due) return s.due;
  return s.compactions >= s.after ? "compactions" : undefined;
}

export type HandoffStatus = "ok" | "missing" | "invalid";

export function readHandoff(filesDir: string): {
  status: HandoffStatus;
  text?: string;
  problems: string[];
  warnings?: string[];
} {
  let text: string;
  try {
    text = fs.readFileSync(handoffFile(filesDir), "utf-8");
  } catch {
    return { status: "missing", problems: [] };
  }
  const r = checkHandoff(text);
  const left = readRotation(filesDir)?.leftRunning ?? [];
  const problems = [
    ...r.problems,
    ...leftRunningProblems(filesDir, text, left),
  ];
  return {
    status: problems.length ? "invalid" : "ok",
    text,
    problems,
    ...(r.warnings.length ? { warnings: r.warnings } : {}),
  };
}

export interface RotationPolicy {
  afterCompactions: number;
  onDue: "auto" | "ask" | "off";
  onPrMerged: boolean;
  standing?: boolean;
  afterContextTokens?: number;
  dailyHour?: number;
  relaunchGapMinutes?: number;
  from?: {
    after_compactions: string;
    on_due: string;
    on_pr_merged: string;
    after_context_tokens: string;
    daily_hour: string;
    relaunch_gap_minutes: string;
  };
}

export interface RotationInfo {
  onDue?: RotationPolicy["onDue"];
  from?: RotationPolicy["from"];
  asked?: number;
  fellBack?: boolean;
  relaunchWanted?: boolean;
  due?: RotateReason;
  compactions: number;
  after: number;
  handoff: HandoffStatus;
  problems?: string[];
  ready: boolean;
  waiting?: number;
  afterContextTokens?: number;
  dailyHour?: number;
}

function standingLimits(policy?: RotationPolicy) {
  const tokens = policy?.afterContextTokens ?? 0;
  const hour = policy?.dailyHour ?? -1;
  return {
    ...(tokens > 0 ? { afterContextTokens: tokens } : {}),
    ...(hour >= 0 ? { dailyHour: hour } : {}),
  };
}

export function rotationInfo(
  stateDir: string,
  rec: AgentRecord,
  policy?: RotationPolicy,
): RotationInfo | null {
  const files = agentFilesDir(stateDir, rec.id);
  const read = readRotation(files);
  if (!read) return null;
  if (
    read.conversation &&
    rec.resumeToken &&
    read.conversation !== rec.resumeToken
  )
    return null;
  const s: RotationState = policy
    ? { ...read, after: policy.afterCompactions }
    : read;
  if (
    policy &&
    s.after > 0 &&
    s.compactions < s.after &&
    s.due === "compactions"
  ) {
    delete s.due;
  }
  const merged = policy ? policy.onPrMerged && policy.standing !== false : true;
  if (!merged && s.due === "pr-merged") delete s.due;
  const due =
    dueFor(s) ??
    (s.after > 0 && merged && rec.outcome?.prMerged && !read.resumedByPerson
      ? "pr-merged"
      : undefined);
  const h = due
    ? readHandoff(files)
    : { status: "missing" as const, problems: [] };
  return {
    ...(due ? { due } : {}),
    ...(policy ? { onDue: policy.onDue } : {}),
    ...(policy?.from ? { from: policy.from } : {}),
    ...(read.asked ? { asked: read.asked } : {}),
    ...(read.fellBack ? { fellBack: true } : {}),
    ...(read.relaunchWanted ? { relaunchWanted: true } : {}),
    compactions: s.compactions,
    after: s.after,
    handoff: h.status,
    ...(h.status === "invalid" ? { problems: h.problems } : {}),
    ready: Boolean(due) && h.status === "ok",
    ...standingLimits(policy),
    ...(due && read.waitingSince && !read.leftRunning && read.waitingOn
      ? { waiting: read.waitingOn }
      : {}),
  };
}

export function archiveHandoff(filesDir: string, tag: string): string {
  const dir = path.join(filesDir, HANDOFFS_DIR);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const safe = tag.replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 80);
  const to = path.join(dir, `${safe}.md`);
  fs.renameSync(handoffFile(filesDir), to);
  return to;
}

export function reasonText(
  reason: RelaunchReason,
  compactions: number,
): string {
  if (reason === "manual") return "a relaunch from its last handoff";
  if (reason === "resume_failed")
    return "a resume with no conversation to continue";
  if (reason === "context") return "its context passed the size limit";
  if (reason === "daily") return "the daily rotation hour";
  return reason === "pr-merged"
    ? "PR merged"
    : `${compactions} ${compactions === 1 ? "compaction" : "compactions"}`;
}

export function newestHandoff(
  filesDir: string,
): { text: string; file: string; kept: boolean } | null {
  const h = readHandoff(filesDir);
  if (h.status === "ok")
    return { text: h.text!, file: handoffFile(filesDir), kept: false };
  const dir = path.join(filesDir, HANDOFFS_DIR);
  let names: string[];
  try {
    names = fs.readdirSync(dir).filter((n) => n.endsWith(".md"));
  } catch {
    return null;
  }
  const dated: { file: string; n: string; at: number }[] = [];
  for (const n of names) {
    const file = path.join(dir, n);
    try {
      dated.push({ file, n, at: fs.statSync(file).mtimeMs });
    } catch {
      /* empty */
    }
  }
  dated.sort((a, b) => b.at - a.at || (a.n < b.n ? 1 : -1));
  for (const x of dated) {
    let text: string;
    try {
      text = fs.readFileSync(x.file, "utf-8");
    } catch {
      continue;
    }
    if (checkHandoff(text).ok) return { text, file: x.file, kept: true };
  }
  return null;
}

export function keptHandoffOf(
  filesDir: string,
  conversation: string | undefined,
): string | null {
  const dir = path.join(filesDir, HANDOFFS_DIR);
  const end = `-${(conversation ?? "conversation").replace(/[^A-Za-z0-9._-]/g, "-")}.md`;
  try {
    const hits = fs
      .readdirSync(dir)
      .filter((n) => n.endsWith(end))
      .sort();
    return hits.length ? path.join(dir, hits[hits.length - 1]) : null;
  } catch {
    return null;
  }
}

export function rotationInstruction(
  filesDir: string,
  reason: RotateReason,
  compactions: number,
): string {
  const why =
    reason === "pr-merged"
      ? "its pull request merged"
      : reason === "context"
        ? "its context passed the size limit"
        : reason === "daily"
          ? "the daily rotation hour passed"
          : `it has compacted ${compactions === 1 ? "once" : `${compactions} times`}`;
  const left = readRotation(filesDir)?.leftRunning ?? [];
  return [
    `Den: this session is done, because ${why} (session rotation).`,
    `Write your handoff now, to ${handoffFile(filesDir)}, with these headings, each filled in:`,
    "## Objective, ## State, ## Open items, ## How to QA, ## Next step.",
    ...(left.length ? leftRunningLines(filesDir, left) : []),
    "Write plainly and explain every ID. Then end your turn.",
    "Den relaunches your role from it in a fresh conversation.",
  ].join("\n");
}

function leftRunningLines(
  filesDir: string,
  left: readonly LeftRunning[],
): string[] {
  return [
    "This background work is still running, and it ends with this conversation:",
    ...left.map(
      (l) =>
        `- ${leftName(l)}${l.branch ? `, branch ${l.branch}` : ""}` +
        (l.kind === "helper"
          ? `: its own handoff goes in ${helperHandoffFile(filesDir, l.id)} (ask it for one, or write it yourself)`
          : ": say what it was running and how to start it again"),
    ),
    "List each one under ## Open items by its ID: what it was doing, its branch, and its handoff file.",
  ];
}

function zoneOr(timeZone: string | undefined): string {
  return isTimeZone(timeZone)
    ? timeZone
    : Intl.DateTimeFormat().resolvedOptions().timeZone;
}

function utcOffset(now: Date, zone: string): string {
  const name =
    new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      timeZoneName: "longOffset",
    })
      .formatToParts(now)
      .find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const m = /^GMT([+-])(\d{2}):(\d{2})$/.exec(name);
  return m ? `UTC${m[1]}${m[2]}:${m[3]}` : "UTC+00:00";
}

export function clockLine(now: Date, timeZone?: string): string {
  const zone = zoneOr(timeZone);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      weekday: "short",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZoneName: "short",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const short = /^GMT/.test(parts.timeZoneName ?? "")
    ? ""
    : `${parts.timeZoneName} `;
  return `It is now ${parts.weekday} ${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute} ${short}(${utcOffset(now, zone)}, ${zone}).`;
}

const CLOCK_HINT =
  "Count any time or ETA from this, not from the times in the handoff or in older messages.";

export function handoffPrompt(
  handoff: string,
  reason: RelaunchReason,
  compactions: number,
  left: readonly LeftRunning[] = [],
  now: Date = new Date(),
  timeZone?: string,
  warnings: readonly string[] = [],
): string {
  const clock = [clockLine(now, timeZone), CLOCK_HINT];
  const warned = warnings.length
    ? [
        "Den accepted this handoff, but its check had wording warnings. Fix the text as you go:",
        ...warnings.map((w) => `- ${w}`),
      ]
    : [];
  const again = left.length
    ? [
        "Your last conversation ended with background work still running, and it stopped. The handoff lists it. Read each one's own handoff, then start each one again:",
        ...left.map((l) => `- ${leftName(l)}`),
      ]
    : [];
  if (reason === "manual" || reason === "resume_failed")
    return [
      "Den relaunched you from the last handoff your role wrote.",
      ...clock,
      "Read it, then carry on from its Next step.",
      ...warned,
      "",
      handoff.trim(),
    ].join("\n");
  return [
    `Den relaunched you from the handoff your last session wrote. That session ended after ${reasonText(reason, compactions)} (session rotation).`,
    ...clock,
    "Read it, then carry on from its Next step.",
    ...again,
    ...warned,
    "",
    handoff.trim(),
  ].join("\n");
}

export function resumeHandoffPrompt(
  handoff: string,
  now: Date = new Date(),
  timeZone?: string,
): string {
  return [
    "Den started you fresh: your last conversation was never written, so it could not be continued.",
    clockLine(now, timeZone),
    CLOCK_HINT,
    "Here is the last handoff your role wrote. Read it, then carry on from its Next step.",
    "",
    handoff.trim(),
  ].join("\n");
}
