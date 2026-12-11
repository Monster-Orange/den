import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { writeFileAtomic } from "../shared/atomic-write.js";

export type NotificationKind =
  | "waiting"
  | "finished"
  | "answer"
  | "mention"
  | "decision"
  | "service"
  | "shared";

export const NOTIFICATION_KINDS: readonly NotificationKind[] = [
  "waiting",
  "finished",
  "answer",
  "mention",
  "decision",
  "service",
  "shared",
];

export interface Notification {
  id: string;
  source: "den" | "hub";
  kind: NotificationKind;
  subject: string;
  scope: string;
  text: string;
  link?: string;
  at: string;
  read: boolean;
  hubRead?: boolean;
  scopeName?: string;
  msg?: NoteMsg;
  settled?: Settled;
  undo?: { approval: string };
  dedupe?: string;
}

export interface Settled {
  reason: string;
  by: string;
  at: string;
  late?: true;
}

export interface NoteMsg {
  key: string;
  vars: Record<string, string | number>;
}

const MSG_KEY = /^bell\.m\.[A-Za-z]{1,24}$/;

function cleanMsg(m: NoteMsg | undefined): NoteMsg | undefined {
  if (!m || !MSG_KEY.test(m.key)) return undefined;
  const vars: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(m.vars ?? {}).slice(0, 8))
    if (/^[a-z]{1,16}$/i.test(k))
      vars[k] =
        typeof v === "number" && Number.isFinite(v) ? v : plain(String(v));
  return { key: m.key, vars };
}

export interface HubNote {
  id: string;
  kind: NotificationKind;
  subject: string;
  scope: string;
  text: string;
  link?: string;
  at: string;
  readBy: string[];
  scopeName?: string;
  msg?: NoteMsg;
}

const field = (v: unknown, max: number): string =>
  typeof v === "string"
    ? v
        .slice(0, max)
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
    : "";

function sharedWords(
  data: unknown,
): { msg: NoteMsg; text: string; slug: string } | null {
  const d = (data && typeof data === "object" ? data : {}) as Record<
    string,
    Record<string, unknown> | undefined
  >;
  const slug = field(d.artifact?.slug, 128);
  const actor = field(d.actor?.login, 64);
  if (!slug || !actor) return null;
  const title = field(d.artifact?.title, 200) || slug;
  const note = field((d as Record<string, unknown>).note, 1000);
  const agent = d.actor?.kind === "agent";
  const key = `bell.m.shared${agent ? "Agent" : ""}${note ? "Note" : ""}`;
  const said = `${agent ? "The agent " : ""}${actor} shared ${title} with you`;
  return {
    msg: { key, vars: { actor, title, ...(note ? { note } : {}) } },
    text: note ? `${said}: ${note}` : said,
    slug,
  };
}

function onHub(link: string, hub: string | undefined): string | undefined {
  let origin = "";
  try {
    origin = hub ? new URL(hub).origin : "";
  } catch {
    origin = "";
  }
  if (!/^https:\/\//.test(origin)) return undefined;
  try {
    const u = new URL(link);
    if (u.protocol === "https:" && u.origin === origin) return link;
  } catch {
    /* empty */
  }
  return `${origin}/`;
}

export function parseHubNote(v: unknown, hubUrl?: string): HubNote | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  const str = (x: unknown, max: number) =>
    typeof x === "string" ? x.slice(0, max) : "";
  const id = str(r.id, 128);
  const kind = r.kind as NotificationKind;
  const subject = str(r.subject, 200);
  if (!id || !NOTIFICATION_KINDS.includes(kind)) return null;
  const at = str(r.at, 64);
  if (!at || Number.isNaN(Date.parse(at))) return null;
  const link = str(r.link, 2048);
  if (kind === "shared") {
    const w = sharedWords(r.data);
    if (!w) return null;
    const home = onHub(link, hubUrl);
    return {
      id,
      kind,
      subject: /^(thread|record):/.test(subject)
        ? subject
        : `record:artifact/${w.slug}`,
      scope: str(r.scope, 128).replace(/[^\w.:/-]/g, ""),
      ...(str(r.scopeName, 120).trim()
        ? { scopeName: plain(str(r.scopeName, 120)) }
        : {}),
      text: w.text,
      msg: w.msg,
      ...(home ? { link: home } : {}),
      at: new Date(at).toISOString(),
      readBy: Array.isArray(r.readBy)
        ? r.readBy.filter((x): x is string => typeof x === "string")
        : [],
    };
  }
  if (!/^(thread|record|agent):/.test(subject)) return null;
  return {
    id,
    kind,
    subject,
    scope: str(r.scope, 128).replace(/[^\w.:/-]/g, ""),
    ...(str(r.scopeName, 120).trim()
      ? { scopeName: plain(str(r.scopeName, 120)) }
      : {}),
    text: str(r.text, 1000),
    ...(/^https:\/\//.test(link) ? { link } : {}),
    at: new Date(at).toISOString(),
    readBy: Array.isArray(r.readBy)
      ? r.readBy.filter((x): x is string => typeof x === "string")
      : [],
  };
}

export interface Mute {
  target: string;
  until: string;
}

interface StoreFile {
  items: Notification[];
  mutes: Mute[];
}

export const NOTIFICATIONS_FILE = "notifications.json";
export const MAX_NOTIFICATIONS = 500;
const MAX_TEXT = 300;

export type Which =
  | { all: true }
  | { id: string }
  | { subject: string }
  | { scope: string };

function matches(n: Notification, w: Which): boolean {
  if ("all" in w) return true;
  if ("id" in w) return n.id === w.id;
  if ("subject" in w) return n.subject === w.subject;
  return n.scope === w.scope;
}

const plain = (v: string) =>
  v
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TEXT);

function readStore(file: string): StoreFile {
  try {
    const v = JSON.parse(fs.readFileSync(file, "utf-8")) as {
      items?: unknown;
      mutes?: unknown;
    };
    const items = Array.isArray(v.items)
      ? (v.items as Notification[]).filter(
          (n) =>
            n &&
            typeof n.id === "string" &&
            typeof n.subject === "string" &&
            NOTIFICATION_KINDS.includes(n.kind),
        )
      : [];
    const mutes = Array.isArray(v.mutes)
      ? (v.mutes as Mute[]).filter(
          (m) =>
            m && typeof m.target === "string" && typeof m.until === "string",
        )
      : [];
    return { items, mutes };
  } catch {
    return { items: [], mutes: [] };
  }
}

function writeStore(file: string, f: StoreFile): void {
  writeFileAtomic(file, `${JSON.stringify(f)}\n`, { mode: 0o600 });
}

type StoreOp = (f: StoreFile) => boolean;

export const NOTIFICATION_LOCK_DEFAULTS = {
  lock_exit_wait_seconds: 2,
  lock_no_pid_seconds: 10,
  lock_live_seconds: 60,
} as const;
export const NOTIFICATION_LOCK_RANGES = {
  lock_exit_wait_seconds: { min: 0, max: 60 },
  lock_no_pid_seconds: { min: 1, max: 3600 },
  lock_live_seconds: { min: 1, max: 86_400 },
} as const;
type LockKey = keyof typeof NOTIFICATION_LOCK_DEFAULTS;

export function notificationLockSettings(block: unknown): {
  exitWaitMs: number;
  noPidMs: number;
  liveMs: number;
  errors: string[];
} {
  const b = (block && typeof block === "object" ? block : {}) as Record<
    string,
    unknown
  >;
  const errors: string[] = [];
  const sec = (k: LockKey): number => {
    const v = b[k];
    const r = NOTIFICATION_LOCK_RANGES[k];
    if (v === undefined || v === null) return NOTIFICATION_LOCK_DEFAULTS[k];
    if (
      typeof v !== "number" ||
      !Number.isFinite(v) ||
      v < r.min ||
      v > r.max
    ) {
      errors.push(
        `notifications.${k} must be a number of seconds from ${r.min} to ${r.max}, got ${JSON.stringify(v)}; using ${NOTIFICATION_LOCK_DEFAULTS[k]}`,
      );
      return NOTIFICATION_LOCK_DEFAULTS[k];
    }
    return v;
  };
  return {
    exitWaitMs: sec("lock_exit_wait_seconds") * 1000,
    noPidMs: sec("lock_no_pid_seconds") * 1000,
    liveMs: sec("lock_live_seconds") * 1000,
    errors,
  };
}

let readLockBlock: () => unknown = () => undefined;
let lockTimes: ReturnType<typeof notificationLockSettings> | undefined;

export function useNotificationConfig(read: () => unknown): void {
  readLockBlock = read;
  lockTimes = undefined;
}

function lockSettings(): ReturnType<typeof notificationLockSettings> {
  if (lockTimes) return lockTimes;
  let block: unknown;
  try {
    block = readLockBlock();
  } catch {
    block = undefined;
  }
  lockTimes = notificationLockSettings(block);
  for (const e of lockTimes.errors) console.error(e);
  return lockTimes;
}
const STORE_LOCK_STEP_MS = 5;

function aliveProcess(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function tryStoreLock(file: string): boolean {
  const lock = `${file}.lock`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    fs.mkdirSync(lock);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    if (!takeBackStoreLock(lock)) return false;
    try {
      fs.mkdirSync(lock);
    } catch {
      return false;
    }
  }
  try {
    writeFileAtomic(path.join(lock, "pid"), String(process.pid));
  } catch {
    /* empty */
  }
  try {
    writeFileAtomic(path.join(lock, "nonce"), crypto.randomUUID());
  } catch {
    /* empty */
  }
  return true;
}

function lockFile(lock: string, name: "pid" | "nonce"): string | null {
  try {
    return fs.readFileSync(path.join(lock, name), "utf-8");
  } catch {
    return null;
  }
}

function lockText(lock: string): string {
  return JSON.stringify([lockFile(lock, "pid"), lockFile(lock, "nonce")]);
}

export function takeBackStoreLock(
  lock: string,
  test?: { afterSeen?: () => void },
): boolean {
  let seen: fs.Stats;
  try {
    seen = fs.statSync(lock);
  } catch {
    return true;
  }
  const seenText = lockText(lock);
  const pid = Number((JSON.parse(seenText)[0] ?? "").trim() || NaN);
  const age = Date.now() - seen.mtimeMs;
  const known = Number.isInteger(pid) && pid > 0;
  const t = lockSettings();
  const left = known ? !aliveProcess(pid) || age >= t.liveMs : age >= t.noPidMs;
  if (!left) return false;
  test?.afterSeen?.();
  const aside = `${lock}.old-${process.pid}-${crypto.randomUUID()}`;
  try {
    fs.renameSync(lock, aside);
  } catch {
    return false;
  }
  try {
    const moved = fs.statSync(aside);
    if (
      moved.ino !== seen.ino ||
      moved.mtimeMs !== seen.mtimeMs ||
      lockText(aside) !== seenText
    ) {
      try {
        fs.renameSync(aside, lock);
      } catch {
        /* empty */
      }
      return false;
    }
  } catch {
    return false;
  }
  fs.rmSync(aside, { recursive: true, force: true });
  return true;
}

function unlockStore(file: string): void {
  fs.rmSync(`${file}.lock`, { recursive: true, force: true });
}

const PENDING = new Map<
  string,
  { ops: StoreOp[]; timer?: NodeJS.Timeout; waiters: (() => void)[] }
>();

function savePendingAtExit(): void {
  const until = Date.now() + lockSettings().exitWaitMs;
  const nap = new Int32Array(new SharedArrayBuffer(4));
  for (const file of [...PENDING.keys()]) {
    const p = PENDING.get(file)!;
    if (p.timer) clearTimeout(p.timer);
    savePending(file, false);
    while (PENDING.has(file) && Date.now() < until) {
      Atomics.wait(nap, 0, 0, STORE_LOCK_STEP_MS);
      savePending(file, false);
    }
  }
}
let exitHooked = false;

function savePending(file: string, retry = true): void {
  const p = PENDING.get(file);
  if (!p) return;
  p.timer = undefined;
  let locked = false;
  try {
    locked = tryStoreLock(file);
  } catch {
    locked = false;
  }
  if (!locked) {
    if (retry)
      p.timer = setTimeout(() => savePending(file), STORE_LOCK_STEP_MS);
    return;
  }
  try {
    const f = readStore(file);
    let changed = false;
    for (const op of p.ops) changed = op(f) || changed;
    if (changed) writeStore(file, f);
  } catch (e) {
    console.error(
      `notifications: ${p.ops.length} waiting change(s) not saved (${(e as NodeJS.ErrnoException).code ?? "error"})`,
    );
  } finally {
    unlockStore(file);
    PENDING.delete(file);
    for (const w of p.waiters) w();
  }
}

function mutedIn(
  mutes: readonly Mute[],
  subject: string,
  scope: string,
  t: string,
): boolean {
  return mutes.some(
    (m) => (m.target === subject || m.target === scope) && m.until > t,
  );
}

export function notificationsSaved(stateDir: string): Promise<void> {
  const p = PENDING.get(path.join(stateDir, NOTIFICATIONS_FILE));
  return p ? new Promise((r) => p.waiters.push(r)) : Promise.resolve();
}

export class NotificationStore {
  private readonly file: string;

  constructor(
    stateDir: string,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.file = path.join(stateDir, NOTIFICATIONS_FILE);
  }

  private read(): StoreFile {
    const f = readStore(this.file);
    for (const op of PENDING.get(this.file)?.ops ?? []) op(f);
    return f;
  }

  private write(f: StoreFile): void {
    writeStore(this.file, f);
  }

  private change<T>(op: (f: StoreFile) => { out: T; changed: boolean }): T {
    if (!PENDING.has(this.file) && tryStoreLock(this.file)) {
      try {
        const f = readStore(this.file);
        const r = op(f);
        if (r.changed) this.write(f);
        return r.out;
      } finally {
        unlockStore(this.file);
      }
    }
    const r = op(this.read());
    if (r.changed) {
      const p = PENDING.get(this.file) ?? { ops: [], waiters: [] };
      PENDING.set(this.file, p);
      p.ops.push((f) => op(f).changed);
      if (!exitHooked) {
        exitHooked = true;
        process.on("exit", savePendingAtExit);
      }
      p.timer ??= setTimeout(() => savePending(this.file), STORE_LOCK_STEP_MS);
    }
    return r.out;
  }

  list(): Notification[] {
    return [...this.read().items].sort((a, b) => b.at.localeCompare(a.at));
  }

  unread(): number {
    return this.read().items.filter((n) => !n.read).length;
  }

  muted(subject: string, scope: string): boolean {
    return mutedIn(this.read().mutes, subject, scope, this.now().toISOString());
  }

  add(n: {
    source?: "den" | "hub";
    kind: NotificationKind;
    subject: string;
    scope: string;
    text: string;
    msg?: NoteMsg;
    link?: string;
    undo?: { approval: string };
  }): Notification | null {
    if (this.muted(n.subject, n.scope)) return null;
    const at = this.now().toISOString();
    const text = plain(n.text);
    const msg = cleanMsg(n.msg);
    const id = crypto.randomUUID();
    return this.change((f) => {
      const same = f.items.find(
        (x) => !x.read && x.subject === n.subject && x.kind === n.kind,
      );
      let out: Notification;
      if (same) {
        same.text = text;
        if (msg) same.msg = msg;
        else delete same.msg;
        same.at = at;
        if (n.link) same.link = n.link;
        if (n.undo) same.undo = { approval: String(n.undo.approval) };
        out = same;
      } else {
        out = {
          id,
          source: n.source ?? "den",
          kind: n.kind,
          subject: n.subject,
          scope: n.scope,
          text,
          ...(msg ? { msg } : {}),
          ...(n.link ? { link: n.link } : {}),
          ...(n.undo ? { undo: { approval: String(n.undo.approval) } } : {}),
          at,
          read: false,
        };
        f.items.push(out);
      }
      f.items.sort((a, b) => a.at.localeCompare(b.at));
      if (f.items.length > MAX_NOTIFICATIONS)
        f.items = f.items.slice(-MAX_NOTIFICATIONS);
      return { out: { ...out } as Notification | null, changed: true };
    });
  }

  post(n: {
    kind: NotificationKind;
    subject?: string;
    scope: string;
    text: string;
    msg: NoteMsg;
    link?: string;
    dedupe?: string;
  }): { id: string; duplicate: boolean } {
    const id = crypto.randomUUID();
    const subject = n.subject ?? `record:post-${id}`;
    const msg = cleanMsg(n.msg);
    return this.change<{ id: string; duplicate: boolean }>((f) => {
      const same = n.dedupe
        ? f.items.find((x) => x.dedupe === n.dedupe)
        : undefined;
      if (same)
        return { out: { id: same.id, duplicate: true }, changed: false };
      const at = this.now().toISOString();
      if (mutedIn(f.mutes, subject, n.scope, at))
        return { out: { id: "", duplicate: false }, changed: false };
      f.items.push({
        id,
        source: "den",
        kind: n.kind,
        subject,
        scope: n.scope,
        text: plain(n.text),
        ...(msg ? { msg } : {}),
        ...(n.link ? { link: n.link } : {}),
        ...(n.dedupe ? { dedupe: n.dedupe } : {}),
        at,
        read: false,
      });
      if (f.items.length > MAX_NOTIFICATIONS)
        f.items = f.items.slice(-MAX_NOTIFICATIONS);
      return { out: { id, duplicate: false }, changed: true };
    });
  }

  syncHub(notes: readonly HubNote[], owner: string | null): string[] {
    const t = this.now().toISOString();
    return this.change((f) => {
      const me = owner?.toLowerCase() ?? null;
      const byId = new Map(
        f.items.filter((x) => x.source === "hub").map((x) => [x.id, x]),
      );
      const listed = new Set<string>();
      const push: string[] = [];
      let changed = false;
      for (const n of notes) {
        const id = `hub:${n.id}`;
        listed.add(id);
        const hubRead = !!me && n.readBy.some((l) => l.toLowerCase() === me);
        const scope = n.scope.startsWith("hub/")
          ? n.scope
          : `hub/${n.scope}`.replace(/\/$/, "");
        const x = byId.get(id);
        if (!x) {
          if (mutedIn(f.mutes, n.subject, scope, t)) continue;
          f.items.push({
            id,
            source: "hub",
            kind: n.kind,
            subject: n.subject,
            scope,
            ...(n.scopeName ? { scopeName: n.scopeName } : {}),
            text: plain(n.text),
            ...(n.msg ? { msg: cleanMsg(n.msg) } : {}),
            ...(n.link ? { link: n.link } : {}),
            at: n.at,
            read: hubRead,
            hubRead,
          });
          changed = true;
          continue;
        }
        const text = plain(n.text);
        const newer = n.at > x.at;
        if (
          x.text !== text ||
          x.at !== n.at ||
          x.link !== n.link ||
          x.scope !== scope ||
          x.scopeName !== n.scopeName
        ) {
          x.text = text;
          x.at = n.at;
          const msg = cleanMsg(n.msg);
          if (msg) x.msg = msg;
          else delete x.msg;
          if (n.link) x.link = n.link;
          else delete x.link;
          x.scope = scope;
          if (n.scopeName) x.scopeName = n.scopeName;
          else delete x.scopeName;
          changed = true;
        }
        if (!me) continue;
        if (hubRead) {
          if (!x.read || !x.hubRead) changed = true;
          x.read = true;
          x.hubRead = true;
        } else if (newer && x.read) {
          x.read = false;
          x.hubRead = false;
          changed = true;
        } else if (x.read && !x.hubRead) {
          push.push(n.id);
        }
      }
      const before = f.items.length;
      f.items = f.items.filter((x) => x.source !== "hub" || listed.has(x.id));
      if (f.items.length !== before) changed = true;
      if (changed) {
        f.items.sort((a, b) => a.at.localeCompare(b.at));
        if (f.items.length > MAX_NOTIFICATIONS)
          f.items = f.items.slice(-MAX_NOTIFICATIONS);
      }
      return { out: push, changed };
    });
  }

  hubMarked(ids: readonly string[]): void {
    if (!ids.length) return;
    const want = new Set(ids.map((i) => `hub:${i}`));
    this.change((f) => {
      let n = 0;
      for (const x of f.items)
        if (want.has(x.id) && !x.hubRead) {
          x.hubRead = true;
          n++;
        }
      return { out: undefined, changed: n > 0 };
    });
  }

  withdraw(subject: string, kind: NotificationKind = "waiting"): boolean {
    return this.change((f) => {
      const before = f.items.length;
      f.items = f.items.filter(
        (x) => !(x.subject === subject && x.kind === kind && !x.read),
      );
      const changed = f.items.length !== before;
      return { out: changed, changed };
    });
  }

  settle(
    id: string,
    s: { reason: string; by: string },
    say: { text: string; msg: NoteMsg },
  ): Notification | null {
    const at = this.now().toISOString();
    return this.change((f) => {
      const x = f.items.find((n) => n.id === id);
      if (!x || x.settled) return { out: null, changed: false };
      x.settled = { reason: plain(s.reason), by: s.by, at };
      x.read = true;
      x.at = at;
      x.text = plain(say.text);
      const msg = cleanMsg(say.msg);
      if (msg) x.msg = msg;
      f.items.sort((a, b) => a.at.localeCompare(b.at));
      return { out: { ...x } as Notification | null, changed: true };
    });
  }

  settledLate(id: string, say: { text: string; msg: NoteMsg }): boolean {
    return this.change((f) => {
      const x = f.items.find((n) => n.id === id);
      if (!x?.settled || x.settled.late) return { out: false, changed: false };
      x.settled.late = true;
      x.text = plain(say.text);
      const msg = cleanMsg(say.msg);
      if (msg) x.msg = msg;
      return { out: true, changed: true };
    });
  }

  remove(match: (n: Notification) => boolean): number {
    return this.change((f) => {
      const before = f.items.length;
      f.items = f.items.filter((x) => !match(x));
      const n = before - f.items.length;
      return { out: n, changed: n > 0 };
    });
  }

  dropUndo(approval: string): number {
    return this.change((f) => {
      let n = 0;
      for (const x of f.items)
        if (x.undo?.approval === approval) {
          delete x.undo;
          x.read = true;
          n++;
        }
      return { out: n, changed: n > 0 };
    });
  }

  markRead(w: Which): number {
    return this.change((f) => {
      let n = 0;
      for (const x of f.items)
        if (!x.read && matches(x, w)) {
          x.read = true;
          n++;
        }
      return { out: n, changed: n > 0 };
    });
  }

  markReadMany(ids: Iterable<string>): number {
    const want = new Set(ids);
    if (!want.size) return 0;
    return this.change((f) => {
      let n = 0;
      for (const x of f.items)
        if (!x.read && want.has(x.id)) {
          x.read = true;
          n++;
        }
      return { out: n, changed: n > 0 };
    });
  }

  clearRead(w: Which = { all: true }): number {
    return this.change((f) => {
      const before = f.items.length;
      f.items = f.items.filter((x) => !(x.read && matches(x, w)));
      const n = before - f.items.length;
      return { out: n, changed: n > 0 };
    });
  }

  mute(target: string, minutes: number): Mute {
    const until = new Date(
      this.now().getTime() + Math.max(1, minutes) * 60_000,
    ).toISOString();
    const t = this.now().toISOString();
    const m = { target, until };
    this.change((f) => {
      f.mutes = f.mutes.filter((x) => x.target !== target && x.until > t);
      f.mutes.push({ ...m });
      return { out: undefined, changed: true };
    });
    return m;
  }

  unmute(target: string): void {
    this.change((f) => {
      f.mutes = f.mutes.filter((m) => m.target !== target);
      return { out: undefined, changed: true };
    });
  }

  mutes(): Mute[] {
    const t = this.now().toISOString();
    return this.read().mutes.filter((m) => m.until > t);
  }
}

export function groupNotifications(
  items: Notification[],
): { scope: string; subjects: { subject: string; items: Notification[] }[] }[] {
  const by = new Map<string, Map<string, Notification[]>>();
  for (const n of [...items].sort((a, b) => b.at.localeCompare(a.at))) {
    const s = by.get(n.scope) ?? new Map<string, Notification[]>();
    const l = s.get(n.subject) ?? [];
    l.push(n);
    s.set(n.subject, l);
    by.set(n.scope, s);
  }
  const waiting = (l: Notification[]) =>
    l.some((n) => n.kind === "waiting" && !n.read) ? 0 : 1;
  return [...by.entries()].map(([scope, s]) => ({
    scope,
    subjects: [...s.entries()]
      .map(([subject, l]) => ({ subject, items: l }))
      .sort(
        (a, b) =>
          waiting(a.items) - waiting(b.items) ||
          b.items[0].at.localeCompare(a.items[0].at),
      ),
  }));
}

export interface NotificationConfig {
  asksPerHour: number;
  hubPollSeconds: number;
}

export function readNotificationConfig(
  den: unknown,
  user: unknown,
): NotificationConfig {
  type N = { asks_per_hour?: unknown; hub_poll_seconds?: unknown };
  const pick = (c: unknown) =>
    ((c as { notifications?: N } | null)?.notifications ?? {}) as N;
  const ask = pick(user).asks_per_hour ?? pick(den).asks_per_hour;
  const poll = pick(user).hub_poll_seconds ?? pick(den).hub_poll_seconds;
  let asksPerHour = 30;
  if (ask !== undefined && ask !== null) {
    if (!(typeof ask === "number" && Number.isInteger(ask) && ask >= 1))
      throw new Error(
        "notifications.asks_per_hour must be a whole number, at least 1",
      );
    asksPerHour = ask;
  }
  let hubPollSeconds = 60;
  if (poll !== undefined && poll !== null) {
    if (
      !(
        typeof poll === "number" &&
        Number.isInteger(poll) &&
        (poll === 0 || (poll >= 10 && poll <= 3600))
      )
    )
      throw new Error(
        "notifications.hub_poll_seconds must be 0 (never) or a whole number from 10 to 3600",
      );
    hubPollSeconds = poll;
  }
  return { asksPerHour, hubPollSeconds };
}

export class AskLimit {
  private readonly asked = new Map<string, number[]>();
  constructor(private readonly now: () => number = Date.now) {}

  take(agent: string, perHour: number): boolean {
    const t = this.now();
    const recent = (this.asked.get(agent) ?? []).filter(
      (at) => t - at < 3_600_000,
    );
    if (recent.length >= perHour) {
      this.asked.set(agent, recent);
      return false;
    }
    recent.push(t);
    this.asked.set(agent, recent);
    return true;
  }
}

export const BELL_SWITCHES = [
  "waiting",
  "finished",
  "hub",
  "pr",
  "release",
  "pick",
  "shared",
] as const;
export type BellSwitch = (typeof BELL_SWITCHES)[number];

export function switchOf(kind: NotificationKind): BellSwitch {
  switch (kind) {
    case "waiting":
      return "waiting";
    case "finished":
      return "finished";
    case "answer":
    case "mention":
      return "hub";
    case "decision":
      return "pick";
    case "service":
      return "release";
    case "shared":
      return "shared";
  }
}

export const BELL_FOLD_DAYS = [3, 7, 14, 30] as const;
export const BELL_FOLD_DAYS_DEFAULT = 7;

export interface BellPrefs {
  off: BellSwitch[];
  foldDays: number;
  finishedChosenOff?: true;
}

export function bellPrefs(user: unknown): BellPrefs {
  const n = (user as { notifications?: Record<string, unknown> } | null)
    ?.notifications;
  const kinds = (n?.kinds ?? {}) as Record<string, unknown>;
  const off = BELL_SWITCHES.filter((s) =>
    typeof kinds[s] === "boolean" ? kinds[s] === false : s === "finished",
  );
  const d = n?.fold_days;
  const foldDays = (BELL_FOLD_DAYS as readonly unknown[]).includes(d)
    ? (d as number)
    : BELL_FOLD_DAYS_DEFAULT;
  return kinds.finished === false
    ? { off, foldDays, finishedChosenOff: true }
    : { off, foldDays };
}

export function needsYou(kind: NotificationKind): boolean {
  return kind === "waiting" || kind === "decision" || kind === "mention";
}

export interface BellView {
  unread: number;
  recent: Notification[];
  updates: Notification[];
  older: Notification[];
  off: BellSwitch[];
  foldDays: number;
}

export function bellView(
  items: Notification[],
  prefs: BellPrefs,
  now = Date.now(),
): BellView {
  const off = new Set(prefs.off);
  const shown = items.filter((n) => !off.has(switchOf(n.kind)));
  const from = now - prefs.foldDays * 86_400_000;
  const old = (n: Notification) => Date.parse(n.at) < from;
  const fresh = shown.filter((n) => !old(n));
  const needs = (n: Notification) => needsYou(n.kind) && !n.settled;
  const recent = fresh.filter(needs);
  return {
    unread: recent.filter((n) => !n.read).length,
    recent,
    updates: fresh.filter((n) => !needs(n)),
    older: shown.filter(old),
    off: prefs.off,
    foldDays: prefs.foldDays,
  };
}
