import { createHash, randomBytes } from "crypto";
import * as fs from "fs";
import * as path from "path";
import { AUDIT_FILE } from "./audit-file.js";
import { writeFileAtomic } from "../shared/atomic-write.js";

export const AUDIT_QUEUE_DIR = path.join("audit", "cli-queue");
export const AUDIT_PERSON_QUEUE_DIR = "audit-person-queue";
export const AUDIT_INTAKE_DIR = "audit-intake";
const BATCHES = "batches";
export const AUDIT_PENDING_DIR = "pending";
const TRASH = "trash";

export const QUEUED_VERBS: readonly string[] = [
  "config-write",
  "hub-link",
  "agents",
  "web-url",
  "hub-den-url",
  "test-person-setup",
];

export const QUEUE_DROPPED_VERB = "audit-queue-dropped";

const ENTRY_MAX_BYTES = 8192;
const DETAIL_MAX = 4000;
export const MAX_PER_PASS = 200;
export const MAX_BYTES_PER_PASS = 256 * 1024;
export const MAX_PER_HOUR = 600;
const ID = /^\d{15}-\d{1,10}-\d{9}-[0-9a-f]{8}$/;
let seq = 0;

export interface CliAuditRow {
  verb: string;
  detail: string;
  outcome?: "refused";
  reason?: string;
  via?: string;
  id?: string;
}

export interface QueuedAuditRow extends CliAuditRow {
  reported: {
    principal?: string;
    at?: string;
    uid: number;
    written: string;
  };
}

export function cleanLine(v: unknown, max: number): string {
  const line = String(v ?? "").split(/[\r\n\u0085\u2028\u2029]/)[0];
  return line.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "").slice(0, max);
}

export function cliAuditRowOf(v: Record<string, unknown>): CliAuditRow | null {
  if (typeof v.verb !== "string" || !QUEUED_VERBS.includes(v.verb)) return null;
  if (typeof v.detail !== "string" || v.detail.length > DETAIL_MAX) return null;
  if (v.outcome !== undefined && v.outcome !== "refused") return null;
  for (const k of ["reason", "via"] as const)
    if (v[k] !== undefined && typeof v[k] !== "string") return null;
  return {
    verb: v.verb,
    detail: cleanLine(v.detail, DETAIL_MAX),
    ...(v.outcome ? { outcome: "refused" as const } : {}),
    ...(typeof v.reason === "string"
      ? { reason: cleanLine(v.reason, 300) }
      : {}),
    ...(v.via === "test-person" ? { via: "test-person" } : {}),
  };
}

export function queueAuditRow(
  stateDir: string,
  row: CliAuditRow & { principal?: string; at?: string },
): string {
  const id = `${Date.now().toString().padStart(15, "0")}-${process.pid}-${String(seq++ % 1e9).padStart(9, "0")}-${randomBytes(4).toString("hex")}`;
  const write = (rel: string) => {
    const dir = path.join(stateDir, rel);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    writeFileAtomic(path.join(dir, `${id}.json`), JSON.stringify(row) + "\n", {
      mode: 0o600,
    });
  };
  const tryBoth = () => {
    try {
      write(AUDIT_PERSON_QUEUE_DIR);
    } catch {
      write(AUDIT_QUEUE_DIR);
    }
  };
  try {
    tryBoth();
  } catch {
    tryBoth();
  }
  return id;
}

export function unqueueAuditRow(stateDir: string, id: string): void {
  if (!ID.test(id)) return;
  for (const rel of [AUDIT_PERSON_QUEUE_DIR, AUDIT_QUEUE_DIR])
    try {
      fs.unlinkSync(path.join(stateDir, rel, `${id}.json`));
    } catch {
      /* empty */
    }
}

function readQueued(file: string): QueuedAuditRow | null {
  let fd: number | null = null;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.nlink !== 1 || st.size > ENTRY_MAX_BYTES)
      return null;
    const buf = Buffer.alloc(st.size);
    fs.readSync(fd, buf, 0, st.size, 0);
    const v = JSON.parse(buf.toString("utf8")) as Record<string, unknown>;
    const row = cliAuditRowOf(v);
    if (!row) return null;
    return {
      ...row,
      reported: {
        ...(typeof v.principal === "string"
          ? { principal: cleanLine(v.principal, 300) }
          : {}),
        ...(typeof v.at === "string" ? { at: cleanLine(v.at, 40) } : {}),
        uid: st.uid,
        written: st.mtime.toISOString(),
      },
    };
  } catch {
    return null;
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

function entryNames(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir)
      .filter((n) => n.endsWith(".json"))
      .sort();
  } catch {
    return [];
  }
}

export interface IntakeCounts {
  taken: number;
  dropped: number;
  duplicate: number;
  waiting: number;
  deferred: number;
  refused: number;
  full: number;
  takenPerson: number;
}

const uid = (): number | null =>
  typeof process.getuid === "function" ? process.getuid() : null;

export function isQueueId(id: unknown): id is string {
  return typeof id === "string" && ID.test(id);
}

const RECENT_IDS = 4096;
const sent = new Map<string, { principal: string; hash: string }>();

export function auditRowHash(row: CliAuditRow): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        row.verb,
        row.detail,
        row.outcome ?? null,
        row.reason ?? null,
      ]),
    )
    .digest("hex");
}

export function rememberSentAuditCopy(
  id: string,
  principal: string,
  hash: string,
): void {
  if (!isQueueId(id)) return;
  sent.delete(id);
  sent.set(id, { principal, hash });
  while (sent.size > RECENT_IDS) sent.delete(sent.keys().next().value!);
}

export function wasSentAuditCopy(
  id: string,
  hash: string,
  fromPerson: boolean,
): boolean {
  const s = sent.get(id);
  if (!s || s.hash !== hash) return false;
  return !fromPerson || s.principal.startsWith("person:");
}

export function sentAuditBudget(
  perHour: number = MAX_PER_HOUR,
): (principal: string, now?: number) => boolean {
  const seen = new Map<string, { start: number; n: number }>();
  return (principal, now = Date.now()) => {
    let b = seen.get(principal);
    if (!b || now - b.start >= 3_600_000) {
      b = { start: now, n: 0 };
      seen.set(principal, b);
      if (seen.size > RECENT_IDS) seen.delete(seen.keys().next().value!);
    }
    if (b.n >= perHour) return false;
    b.n++;
    return true;
  };
}

export const SETTLE_MS = 15_000;
const MAX_PENDING = 2 * MAX_PER_HOUR;
const MAX_BATCHES = 8;
const SCAN_PER_PASS = 2000;
const NAME = /^(\d{15}-\d{1,10}-\d{9}-[0-9a-f]{8})\.json$/;
let arrived = 0;
const arrival = () =>
  `${Date.now().toString().padStart(15, "0")}-${String(arrived++ % 1e9).padStart(9, "0")}`;

function someNames(dir: string, max: number): fs.Dirent[] {
  const out: fs.Dirent[] = [];
  let d: fs.Dir | null = null;
  try {
    d = fs.opendirSync(dir);
    for (let e = d.readSync(); e && out.length < max; e = d.readSync())
      out.push(e);
  } catch {
    /* empty */
  } finally {
    d?.closeSync();
  }
  return out;
}

function clearTrash(
  trash: string,
  budget: number,
  toTrash: (p: string) => void,
): void {
  let ops = 0;
  for (const e of someNames(trash, budget)) {
    if (ops >= budget) return;
    const x = path.join(trash, e.name);
    ops++;
    try {
      if (!fs.lstatSync(x).isDirectory()) {
        fs.unlinkSync(x);
        continue;
      }
      const inner = someNames(x, budget - ops);
      if (!inner.length) {
        fs.rmdirSync(x);
        continue;
      }
      for (const i of inner) {
        ops++;
        const p = path.join(x, i.name);
        try {
          if (fs.lstatSync(p).isDirectory()) toTrash(p);
          else fs.unlinkSync(p);
        } catch {
          /* empty */
        }
      }
    } catch {
      /* empty */
    }
  }
}

export function takeQueuedAuditRows(
  stateDir: string,
  record: (row: QueuedAuditRow) => void,
  max: number = MAX_PER_PASS,
  o: {
    settleMs?: number;
    now?: number;
    seen?: (id: string, hash: string, fromPerson: boolean) => boolean;
    maxPending?: number;
    scanPerPass?: number;
    personMax?: number;
  } = {},
): IntakeCounts {
  const out: IntakeCounts = {
    taken: 0,
    dropped: 0,
    duplicate: 0,
    waiting: 0,
    deferred: 0,
    refused: 0,
    full: 0,
    takenPerson: 0,
  };
  const settleMs = o.settleMs ?? 0;
  const now = o.now ?? Date.now();
  const maxPending = o.maxPending ?? MAX_PENDING;
  const scan = o.scanPerPass ?? SCAN_PER_PASS;
  const isOwnDir = (p: string) => {
    const st = fs.lstatSync(p);
    return st.isDirectory() && (uid() === null || st.uid === uid());
  };
  const intake = path.join(stateDir, AUDIT_INTAKE_DIR);
  const [batches, pending, trash] = [BATCHES, AUDIT_PENDING_DIR, TRASH].map(
    (d) => path.join(intake, d),
  );
  try {
    for (const d of [batches, pending, trash])
      fs.mkdirSync(d, { recursive: true, mode: 0o700 });
    if (![intake, batches, pending, trash].every(isOwnDir)) return out;
  } catch {
    return out;
  }
  const toTrash = (p: string) => {
    try {
      fs.renameSync(
        p,
        path.join(trash, `${arrival()}-${randomBytes(4).toString("hex")}`),
      );
    } catch {
      /* empty */
    }
  };

  clearTrash(trash, scan, toTrash);

  const SOURCES = [
    { tag: "p", rel: AUDIT_PERSON_QUEUE_DIR },
    { tag: "a", rel: AUDIT_QUEUE_DIR },
  ] as const;
  const tagOf = (n: string) => /^\d{15}-\d{9}-([pa])/.exec(n)?.[1] ?? "a";
  const count = (dir: string, tag: string, max: number) =>
    someNames(dir, 2 * max + 2).filter((e) => tagOf(e.name) === tag).length;
  const room: Record<string, number> = {};
  for (const { tag } of SOURCES)
    room[tag] = maxPending - count(pending, tag, maxPending);
  for (const { tag, rel } of SOURCES) {
    const queue = path.join(stateDir, rel);
    let st: fs.Stats;
    try {
      st = fs.lstatSync(queue);
    } catch {
      continue;
    }
    if (!st.isDirectory() || (uid() !== null && st.uid !== uid())) {
      toTrash(queue);
      out.refused++;
      continue;
    }
    if (room[tag] <= 0 || count(batches, tag, MAX_BATCHES) >= MAX_BATCHES) {
      out.full++;
      continue;
    }
    try {
      fs.renameSync(queue, path.join(batches, `${arrival()}-${tag}`));
    } catch {
      /* empty */
    }
  }

  const byPersonFirst = (x: string, y: string) =>
    tagOf(x) === tagOf(y)
      ? x < y
        ? -1
        : x > y
          ? 1
          : 0
      : tagOf(x) === "p"
        ? -1
        : 1;
  let budget = scan;
  for (const b of someNames(batches, 2 * MAX_BATCHES + 2)
    .map((e) => e.name)
    .sort(byPersonFirst)) {
    if (budget <= 0) break;
    const tag = tagOf(b);
    if (room[tag] <= 0) continue;
    const dir = path.join(batches, b);
    try {
      if (!isOwnDir(dir)) {
        toTrash(dir);
        continue;
      }
    } catch {
      continue;
    }
    const names = someNames(dir, budget)
      .map((e) => e.name)
      .sort();
    budget -= names.length;
    for (const n of names) {
      const file = path.join(dir, n);
      const id = NAME.exec(n)?.[1];
      let st: fs.Stats | null = null;
      try {
        st = fs.lstatSync(file);
      } catch {
        continue;
      }
      if (!id || !st.isFile() || st.nlink !== 1 || st.size > ENTRY_MAX_BYTES) {
        toTrash(file);
        out.dropped++;
        continue;
      }
      if (room[tag] <= 0) break;
      try {
        const to = path.join(pending, `${arrival()}-${tag}--${id}.json`);
        fs.renameSync(file, to);
        if (!fs.lstatSync(to).isFile()) {
          toTrash(to);
          out.dropped++;
          continue;
        }
        room[tag]--;
      } catch {
        /* empty */
      }
    }
    if (someNames(dir, 1).length === 0) {
      try {
        fs.rmdirSync(dir);
      } catch {
        toTrash(dir);
      }
    }
  }

  let bytes = 0;
  for (const n of someNames(pending, 2 * maxPending + 2)
    .map((e) => e.name)
    .sort(byPersonFirst)) {
    const file = path.join(pending, n);
    const id = n.slice(n.indexOf("--") + 2, -".json".length);
    let st: fs.Stats;
    try {
      st = fs.lstatSync(file);
    } catch {
      continue;
    }
    if (!st.isFile()) {
      toTrash(file);
      out.dropped++;
      continue;
    }
    const age = now - st.mtimeMs;
    if (settleMs > 0 && age >= -1000 && age < settleMs) {
      out.waiting++;
      continue;
    }
    const fromPerson = tagOf(n) === "p";
    const cap = fromPerson ? (o.personMax ?? max) : max;
    const takenHere = fromPerson
      ? out.takenPerson
      : out.taken - out.takenPerson;
    if (takenHere >= cap || bytes + st.size > MAX_BYTES_PER_PASS) {
      out.deferred++;
      continue;
    }
    const row = readQueued(file);
    try {
      fs.unlinkSync(file);
    } catch {
      toTrash(file);
    }
    if (!row) {
      out.dropped++;
      continue;
    }
    if (o.seen?.(id, auditRowHash(row), fromPerson)) {
      out.duplicate++;
      continue;
    }
    try {
      record(row);
      bytes += st.size;
      out.taken++;
      if (fromPerson) out.takenPerson++;
    } catch {
      out.dropped++;
    }
  }
  return out;
}

export function startAuditQueueIntake(
  stateDir: string,
  record: (row: QueuedAuditRow) => void,
  o: {
    intervalMs?: number;
    perHour?: number;
    settleMs?: number;
    windowMs?: number;
    now?: () => number;
    seen?: (id: string, hash: string, fromPerson: boolean) => boolean;
    onDropped?: (c: IntakeCounts) => void;
  } = {},
): () => void {
  const now = o.now ?? Date.now;
  const perHour = o.perHour ?? MAX_PER_HOUR;
  const windowMs = o.windowMs ?? 600_000;
  let hourStart = now();
  let thisHour = 0;
  let thisHourPerson = 0;
  let windowStart: number | null = null;
  let sum: IntakeCounts | null = null;
  let busy = false;
  const pass = () => {
    if (busy) return;
    busy = true;
    try {
      if (now() - hourStart >= 3_600_000) {
        hourStart = now();
        thisHour = 0;
        thisHourPerson = 0;
      }
      const c = takeQueuedAuditRows(
        stateDir,
        record,
        Math.max(0, Math.min(MAX_PER_PASS, perHour - thisHour)),
        {
          personMax: Math.max(
            0,
            Math.min(MAX_PER_PASS, perHour - thisHourPerson),
          ),
          settleMs: o.settleMs ?? SETTLE_MS,
          now: now(),
          ...(o.seen ? { seen: o.seen } : {}),
        },
      );
      thisHour += c.taken - c.takenPerson;
      thisHourPerson += c.takenPerson;
      if (c.dropped || c.refused || c.full) {
        sum = sum
          ? {
              ...sum,
              dropped: sum.dropped + c.dropped,
              refused: sum.refused + c.refused,
              full: sum.full + c.full,
            }
          : {
              ...c,
              taken: 0,
              takenPerson: 0,
              duplicate: 0,
              waiting: 0,
              deferred: 0,
            };
        windowStart ??= now();
      }
      if (sum && windowStart !== null && now() - windowStart >= windowMs) {
        o.onDropped?.(sum);
        sum = null;
        windowStart = null;
      }
    } catch {
      /* empty */
    } finally {
      busy = false;
    }
  };
  pass();
  const timer = setInterval(pass, o.intervalMs ?? 5000);
  timer.unref?.();
  return () => clearInterval(timer);
}

export function droppedDetail(c: IntakeCounts): string {
  const parts = [
    ...(c.dropped ? [`${c.dropped} that weren't entries`] : []),
    ...(c.full
      ? [
          `none: the intake was full, so queues waited where they were ${c.full} time${c.full === 1 ? "" : "s"}`,
        ]
      : []),
    ...(c.refused
      ? [
          `a link in the queue folder's place, removed ${c.refused} time${c.refused === 1 ? "" : "s"}`,
        ]
      : []),
  ];
  return `queued audit entries: ${parts.join(", ")}`;
}

export function readAuditRows(stateDir: string): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = [];
  try {
    for (const line of fs
      .readFileSync(path.join(stateDir, AUDIT_FILE), "utf8")
      .split("\n")) {
      if (!line.trim()) continue;
      try {
        rows.push(JSON.parse(line) as Record<string, unknown>);
      } catch {
        /* empty */
      }
    }
  } catch {
    /* empty */
  }
  for (const rel of [AUDIT_PERSON_QUEUE_DIR, AUDIT_QUEUE_DIR]) {
    const dir = path.join(stateDir, rel);
    try {
      if (!fs.lstatSync(dir).isDirectory()) continue;
    } catch {
      continue;
    }
    for (const n of entryNames(dir)) {
      const row = readQueued(path.join(dir, n));
      if (row) rows.push(queuedEntryOf(row, row.reported.written));
    }
  }
  return rows;
}

export function queuedEntryOf(
  row: QueuedAuditRow,
  ts: string,
): Record<string, unknown> {
  return {
    ts,
    actor: "user",
    unverified: true,
    queued: true,
    reported: { ...row.reported, ...(row.via ? { via: row.via } : {}) },
    verb: row.verb,
    detail: row.detail,
    ...(row.outcome ? { outcome: row.outcome } : {}),
    ...(row.reason ? { reason: row.reason } : {}),
  };
}
