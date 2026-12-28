import type { RecordedProcessGroup } from "../shared/process/process-group.js";
import * as os from "os";
import {
  classRank,
  windowHeld,
  windowOpens,
  type GateClasses,
} from "./classes.js";
import { PASS_NOTICE_AFTER } from "./pass-notice.js";

export type GateKind = "browser" | "cpu";

export type EstimateSource = "given" | "label" | "actor" | "default";

export const DEFAULT_ESTIMATE_MIN = 10;

export const queueMinOf = (e: GateEntry): number =>
  e.expectedMin ?? e.estimateMin;

export interface GateEntry {
  labelled?: false;
  id: string;
  kind: GateKind;
  who: string;
  project?: string;
  checkout?: string;
  label: string;
  pid: number;
  runPid?: number;
  group?: number;
  groupRec?: RecordedProcessGroup;
  boot?: number;
  cmd?: string;
  startHold?: { load: number; limit: number; since: string };
  askedAt: string;
  orphanedAt?: string;
  grantedAt?: string;
  flaggedAt?: string;
  estimateMin: number;
  estimateFrom?: EstimateSource;
  expectedMin?: number;
  expectedFrom?: EstimateSource;
  padded?: boolean;
  agent?: boolean;
  actor?: string;
  install?: string;
  priority?: { for: "release"; reason: string; at?: string };
  mcp?: {
    install: string;
    claimBy?: string;
    renewedAt?: string;
    awayAt?: string;
    awaySince?: string;
    awayWhy?: string;
    awayCode?: string;
    toldSkipped?: boolean;
    passes?: number;
    firstAskedAt?: string;
  };
  where?: string;
  pwVersion?: string;
  browserEndpoint?: string;
  hostWhy?: string;
  onlyBoxes?: string[];
  boxesOnly?: true;
  box?: string;
  boxTimeScale?: number;
  yields?: { to: string; at: string }[];
  remote?: {
    runner: string;
    tokenId: string;
    leaseUntil: string;
  };
}

export interface GateSettings {
  cpuSlots: number;
  cpuSlotsBesideBrowser: number;
  cpuSlotsBesideReleaseBrowser: number;
  localBrowserSlots: number;
  cpuHoldLoad: number;
  loadHoldPerCore: number;
  maxStartLoad: number;
  maxStartWaitMinutes: number;
  reapGraceSeconds: number;
  memoryFreeMinPercent: number;
  swapHoldGb: number;
  swapGrowGb: number;
  swapGrowWindowSeconds: number;
  memoryReadingKeepSeconds: number;
  lockWaitSeconds: number;
  vmMemoryShare: number;
  overrunMarginMinutes: number;
  overrunBellMultiple: number;
  remoteRenewSeconds: number;
  remoteLapseSeconds: number;
  remoteMaxSlots: number;
  remoteMaxAsks: number;
  priorityMax: number;
  priorityPassLimitMinutes: number;
  releasePassOtherKindMinutes: number;
  priorityAgents: boolean;
  priorityRunners: boolean;
  claimMinutes: number;
  mcpRenewMinutes: number;
  mcpLapseMinutes: number;
  mcpGraceMinutes: number;
  waiterReturnMinutes: number;
  holderSilentMinutes: number;
  classes?: GateClasses;
  classOrder?: string;
  classMap?: string;
  classWindows?: string;
  browserRequiresContainer: boolean;
  browserContainerStrict: boolean;
  browserBoxDefault: "any" | "local";
  browserHostOnly: string;
  routeAgents: boolean;
  routeCommands: string[];
  throwawaySweep: boolean;
}

export function maxStartLoadDefault(): number {
  const cores = os.availableParallelism?.() ?? os.cpus().length;
  return Math.round(Math.max(1, cores) * 1.5);
}

export function cpuHoldLoadDefault(): number {
  const cores = os.availableParallelism?.() ?? os.cpus().length;
  return Math.round((Math.max(1, cores) * 4) / 3);
}

export const GATE_DEFAULTS: GateSettings = {
  cpuSlots: 2,
  cpuSlotsBesideBrowser: 2,
  cpuSlotsBesideReleaseBrowser: 0,
  localBrowserSlots: 1,
  cpuHoldLoad: cpuHoldLoadDefault(),
  loadHoldPerCore: 3,
  maxStartLoad: maxStartLoadDefault(),
  maxStartWaitMinutes: 10,
  reapGraceSeconds: 10,
  memoryFreeMinPercent: 10,
  swapHoldGb: 8,
  swapGrowGb: 2,
  swapGrowWindowSeconds: 300,
  memoryReadingKeepSeconds: 30,
  lockWaitSeconds: 10,
  vmMemoryShare: 1,
  overrunMarginMinutes: 15,
  overrunBellMultiple: 2,
  remoteRenewSeconds: 30,
  remoteLapseSeconds: 120,
  remoteMaxSlots: 4,
  remoteMaxAsks: 4,
  priorityMax: 1,
  priorityPassLimitMinutes: 0,
  releasePassOtherKindMinutes: 30,
  priorityAgents: true,
  priorityRunners: true,
  claimMinutes: 3,
  mcpRenewMinutes: 5,
  mcpLapseMinutes: 15,
  mcpGraceMinutes: 15,
  waiterReturnMinutes: 10,
  holderSilentMinutes: 10,
  browserRequiresContainer: process.platform === "darwin",
  browserContainerStrict: false,
  browserBoxDefault: "any",
  browserHostOnly: "",
  routeAgents: true,
  throwawaySweep: true,
  routeCommands: [
    "jest",
    "vitest",
    "tsc",
    "playwright",
    "npm test",
    "npm run test*",
    "node --test",
    "eslint",
    "npm run typecheck",
    "npm run lint*",
  ],
};

const t = (iso: string | undefined) => (iso ? Date.parse(iso) : NaN);

export function byAsked(a: GateEntry, b: GateEntry): number {
  return t(a.askedAt) - t(b.askedAt) || a.id.localeCompare(b.id);
}

type PrioritySettings = Pick<
  GateSettings,
  | "priorityMax"
  | "priorityPassLimitMinutes"
  | "releasePassOtherKindMinutes"
  | "classes"
>;

type QueueSettings = PrioritySettings &
  Pick<
    GateSettings,
    | "cpuSlotsBesideBrowser"
    | "cpuSlotsBesideReleaseBrowser"
    | "localBrowserSlots"
  >;

function besideOf(s: Partial<QueueSettings>): number {
  const n = s.cpuSlotsBesideBrowser ?? GATE_DEFAULTS.cpuSlotsBesideBrowser;
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
}

function besideReleaseOf(s: Partial<QueueSettings>): number {
  const n =
    s.cpuSlotsBesideReleaseBrowser ??
    GATE_DEFAULTS.cpuSlotsBesideReleaseBrowser;
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
}

type RoomRun = Pick<GateEntry, "kind" | "priority"> &
  Partial<Pick<GateEntry, "id" | "estimateMin" | "boxTimeScale" | "mcp">>;

function localBrowserOf(s: Partial<QueueSettings>): number {
  const n = s.localBrowserSlots ?? GATE_DEFAULTS.localBrowserSlots;
  return Number.isFinite(n) ? Math.max(1, Math.floor(n)) : 1;
}

function mayRunHere(e: GateEntry): boolean {
  const w = e.where ?? "local";
  return w === "local" || (w === "any" && !e.boxesOnly);
}

const releaseWaitsHere = (e: GateEntry): boolean =>
  !e.grantedAt &&
  e.kind === "browser" &&
  keepsPriority(e) &&
  mayRunHere(e);

function releaseWaiting(
  entries: GateEntry[],
  s: Partial<PrioritySettings>,
  now: number,
): Map<string, string[]> {
  const held = windowHeld(entries, s.classes, now);
  return new Map(
    entries
      .filter((e) => releaseWaitsHere(e) && !held.has(e.id))
      .map((e) => [e.id, yieldedTo(e, entries)]),
  );
}

export function releaseWaitsFor(
  entries: GateEntry[],
  id: string,
  s: Partial<QueueSettings> = GATE_DEFAULTS,
  now: number = Date.now(),
): { ids: string[]; at: number } | undefined {
  const me = entries.find((e) => e.id === id);
  if (!me || !releaseWaitsHere(me)) return undefined;
  const byEnd = (kind: GateKind) =>
    entries
      .filter((e) => e.grantedAt && e.kind === kind && !e.box)
      .sort((a, b) => queueEnd(a) - queueEnd(b));
  const over = (list: GateEntry[], room: number) =>
    list.slice(0, Math.max(0, list.length - room));
  const blockers = [
    ...over(byEnd("browser"), localBrowserOf(s) - 1),
    ...over(byEnd("cpu"), besideReleaseOf(s)),
  ];
  return blockers.length
    ? {
        ids: blockers.map((e) => e.id),
        at: Math.max(now, ...blockers.map(queueEnd)),
      }
    : undefined;
}

export function localRoom(
  entries: GateEntry[],
  s: Pick<GateSettings, "cpuSlots"> & Partial<QueueSettings>,
  now: number = Date.now(),
) {
  const holders = entries.filter((e) => e.grantedAt);
  let browser = holders.filter((e) => e.kind === "browser" && !e.box).length;
  let cpu = holders.filter(
    (e) => e.kind === "cpu" || (e.kind === "browser" && !!e.box),
  ).length;
  let cpuRuns = holders.filter((e) => e.kind === "cpu").length;
  const local = holders.filter((e) => e.kind === "browser" && !e.box);
  let release = local.some((e) => !!e.priority);
  let draining: number | undefined;
  let drainingAlone: number | undefined;
  const beside = besideOf(s);
  const besideRelease = besideReleaseOf(s);
  const browserSlots = localBrowserOf(s);
  const slots = Math.max(1, Math.floor(s.cpuSlots));
  const waiting = releaseWaiting(entries, s, now);
  const browserEnds = local.map(expectedEnd);
  const runEnd = (r: RoomRun) =>
    now + (r.estimateMin ?? 0) * (r.boxTimeScale ?? 1) * 60_000;
  const browserFreeAt = (): number =>
    browser < browserSlots ? now : Math.min(...browserEnds);
  const overlapsFree = (r: RoomRun) => runEnd(r) >= browserFreeAt();
  const cpuFits = (r: RoomRun): boolean => {
    let any = slots;
    let alone = Infinity;
    if (browser > 0) {
      if (release) alone = besideRelease;
      else any = Math.min(any, beside);
    }
    if (overlapsFree(r)) {
      const heldBack =
        !keepsPriority(r) &&
        [...waiting.values()].some((to) => !to.includes(r.id!));
      if (heldBack) alone = Math.min(alone, besideRelease);
      if (draining !== undefined) any = Math.min(any, draining);
      if (drainingAlone !== undefined) alone = Math.min(alone, drainingAlone);
    }
    return cpu < any && cpuRuns < alone;
  };
  return {
    fits(r: RoomRun): boolean {
      if (r.kind === "cpu") return cpuFits(r);
      if (browser >= browserSlots) return false;
      return r.priority ? cpuRuns <= besideRelease : cpu <= beside;
    },
    take(r: RoomRun, place = "local"): void {
      if (place !== "local") {
        waiting.delete(r.id!);
        return;
      }
      if (r.kind === "browser") {
        browser++;
        browserEnds.push(runEnd(r));
        if (r.priority) release = true;
      } else {
        cpu++;
        cpuRuns++;
      }
    },
    wait(r: RoomRun): void {
      if (r.kind !== "browser") return;
      if (r.priority)
        drainingAlone = Math.min(drainingAlone ?? Infinity, besideRelease);
      else if (browser < browserSlots)
        draining = Math.min(draining ?? Infinity, beside);
    },
  };
}

const keepsPriority = (e: Pick<GateEntry, "priority" | "mcp">): boolean =>
  !!e.priority && (e.mcp?.passes ?? 0) < PASS_NOTICE_AFTER;

export function priorityIds(
  entries: GateEntry[],
  s: Partial<PrioritySettings> = GATE_DEFAULTS,
): Set<string> {
  const max = Math.max(
    0,
    Math.floor(s.priorityMax ?? GATE_DEFAULTS.priorityMax),
  );
  const out = new Set<string>();
  const n: Record<string, number> = {};
  for (const w of entries
    .filter((e) => !e.grantedAt && keepsPriority(e))
    .sort(byAsked)) {
    if ((n[w.kind] ?? 0) >= max) continue;
    n[w.kind] = (n[w.kind] ?? 0) + 1;
    out.add(w.id);
  }
  return out;
}

export function queueOrder(
  entries: GateEntry[],
  s: Partial<QueueSettings> = GATE_DEFAULTS,
  now: number = Date.now(),
): GateEntry[] {
  const c = s.classes;
  const rank = (e: GateEntry) => classRank(e, c);
  const q = entries
    .filter((e) => !e.grantedAt)
    .sort((a, b) => rank(a) - rank(b) || byAsked(a, b));
  const pri = priorityIds(entries, s);
  const limitMs =
    (s.priorityPassLimitMinutes ?? GATE_DEFAULTS.priorityPassLimitMinutes) *
    60_000;
  for (const p of q.filter((e) => pri.has(e.id))) {
    const from = q.indexOf(p);
    q.splice(from, 1);
    let to = from;
    for (let i = from - 1; i >= 0; i--) {
      const w = q[i]!;
      if (w.kind !== p.kind) continue;
      if (pri.has(w.id)) break;
      if (keepsPriority(w) && (limitMs <= 0 || now - t(w.askedAt) > limitMs))
        break;
      to = i;
    }
    q.splice(to, 0, p);
  }
  const otherMs =
    (s.releasePassOtherKindMinutes ??
      GATE_DEFAULTS.releasePassOtherKindMinutes) * 60_000;
  const passesOther = (p: GateEntry, w: GateEntry) =>
    otherMs > 0 &&
    w.kind !== p.kind &&
    !w.priority &&
    (byAsked(p, w) < 0 || now - t(w.askedAt) <= otherMs);
  for (const p of q.filter((e) => pri.has(e.id))) {
    const from = q.indexOf(p);
    let to = from;
    for (let i = from - 1; i >= 0; i--) {
      const w = q[i]!;
      if (!passesOther(p, w)) break;
      to = i;
    }
    q.splice(from, 1);
    q.splice(to, 0, p);
  }
  const outranks = (w: GateEntry, m: GateEntry) =>
    (pri.has(w.id) &&
      !pri.has(m.id) &&
      (w.kind === m.kind || passesOther(w, m))) ||
    rank(w) < rank(m);
  return windowLast(applyYields(q, outranks), entries, s, now);
}

function applyYields(
  q: GateEntry[],
  outranks: (w: GateEntry, moved: GateEntry) => boolean = () => false,
): GateEntry[] {
  const moves = q
    .flatMap((e) => (e.yields ?? []).map((y) => ({ from: e.id, ...y })))
    .sort((a, b) => t(a.at) - t(b.at));
  for (const m of moves) {
    const at = q.findIndex((e) => e.id === m.from);
    const to = q.findIndex((e) => e.id === m.to);
    if (at < 0 || to <= at) continue;
    if (q.slice(at + 1, to).some((w) => outranks(w, q[to]!))) continue;
    const [w] = q.splice(to, 1);
    q.splice(at, 0, w!);
  }
  return q;
}

function windowLast(
  q: GateEntry[],
  entries: GateEntry[],
  s: Partial<PrioritySettings>,
  now: number,
): GateEntry[] {
  const held = windowHeld(entries, s.classes, now);
  if (!held.size) return q;
  return [
    ...q.filter((e) => !held.has(e.id)),
    ...q.filter((e) => held.has(e.id)),
  ];
}

export function yieldedTo(e: GateEntry, entries: GateEntry[]): string[] {
  if (e.grantedAt || !e.yields?.length) return [];
  const waiting = new Set(entries.filter((x) => !x.grantedAt).map((x) => x.id));
  return [...new Set(e.yields.map((y) => y.to))].filter((id) =>
    waiting.has(id),
  );
}

export function passedBy(
  entries: GateEntry[],
  id: string,
  s: Partial<PrioritySettings> = GATE_DEFAULTS,
  now: number = Date.now(),
): string[] {
  const p = entries.find((e) => e.id === id);
  if (!p || p.grantedAt) return [];
  const order = queueOrder(entries, s, now);
  const at = order.indexOf(p);
  const before = queueOrder(
    entries,
    { ...s, releasePassOtherKindMinutes: 0 },
    now,
  );
  const ahead = new Set(before.slice(0, before.indexOf(p)).map((w) => w.id));
  return order
    .slice(at + 1)
    .filter(
      (w) =>
        (w.kind === p.kind && byAsked(w, p) < 0) ||
        (w.kind !== p.kind && ahead.has(w.id)),
    )
    .map((w) => w.id);
}

export type LoadHold =
  | { why: "release"; load: number; limit: number }
  | {
      why: "cores";
      load: number;
      limit: number;
      perCore: number;
      cores: number;
    };

export function loadHold(
  entries: GateEntry[],
  s: Partial<Pick<GateSettings, "cpuHoldLoad" | "loadHoldPerCore">>,
  load: number | undefined,
  cores?: number,
): LoadHold | undefined {
  if (load === undefined || !Number.isFinite(load)) return undefined;
  const limit = s.cpuHoldLoad ?? GATE_DEFAULTS.cpuHoldLoad;
  const release = entries.some(
    (e) => e.grantedAt && e.kind === "browser" && !!e.priority,
  );
  if (limit > 0 && load >= limit && release)
    return { why: "release", load, limit };
  const perCore = s.loadHoldPerCore ?? GATE_DEFAULTS.loadHoldPerCore;
  if (!(perCore > 0) || !(cores !== undefined && cores > 0)) return undefined;
  const coreLimit = Math.round(perCore * cores * 100) / 100;
  const cpuGoing = entries.some((e) => e.grantedAt && e.kind === "cpu");
  return load > coreLimit && cpuGoing
    ? { why: "cores", load, limit: coreLimit, perCore, cores }
    : undefined;
}

export function startHold(
  s: Partial<Pick<GateSettings, "maxStartLoad">>,
  load: number | undefined,
): { load: number; limit: number } | undefined {
  if (load === undefined || !Number.isFinite(load)) return undefined;
  const limit = s.maxStartLoad ?? GATE_DEFAULTS.maxStartLoad;
  return limit > 0 && load >= limit ? { load, limit } : undefined;
}

export interface MemoryHold {
  why: "memory";
  free: number;
  limit: number;
  unavailable?: true;
}

export type MachineReading = number | null;

export const MEMORY_NOT_MEASURED_WORDS =
  "memory isn't measured on this platform: memory holds don't apply";

export function memoryHold(
  entries: GateEntry[],
  s: Partial<Pick<GateSettings, "memoryFreeMinPercent">>,
  free: MachineReading | undefined,
): MemoryHold | undefined {
  if (free === undefined || free === null) return undefined;
  const limit = s.memoryFreeMinPercent ?? GATE_DEFAULTS.memoryFreeMinPercent;
  if (!(limit > 0)) return undefined;
  const localGoing = entries.some((e) => e.grantedAt && !e.remote);
  if (!Number.isFinite(free))
    return localGoing
      ? { why: "memory", free: NaN, limit, unavailable: true }
      : undefined;
  if (free >= limit) return undefined;
  return localGoing ? { why: "memory", free, limit } : undefined;
}

export interface SwapHold {
  why: "swap";
  usedGb: number;
  limitGb: number;
  cause?: "memory-low" | "growing";
  grewGb?: number;
  windowSeconds?: number;
  unavailable?: true;
}

export interface SwapPressure {
  free?: MachineReading;
  grewGb?: number;
}

export function swapHold(
  entries: GateEntry[],
  s: Partial<
    Pick<
      GateSettings,
      | "swapHoldGb"
      | "swapGrowGb"
      | "swapGrowWindowSeconds"
      | "memoryFreeMinPercent"
    >
  >,
  usedGb: MachineReading | undefined,
  pressure: SwapPressure = {},
): SwapHold | undefined {
  if (usedGb === undefined || usedGb === null) return undefined;
  const limitGb = s.swapHoldGb ?? GATE_DEFAULTS.swapHoldGb;
  if (!(limitGb > 0)) return undefined;
  if (!entries.some((e) => e.grantedAt && !e.remote)) return undefined;
  if (!Number.isFinite(usedGb))
    return { why: "swap", usedGb: NaN, limitGb, unavailable: true };
  if (usedGb <= limitGb) return undefined;
  const hold = { why: "swap" as const, usedGb, limitGb };
  if (memoryHold(entries, s, pressure.free))
    return { ...hold, cause: "memory-low" };
  const growGb = s.swapGrowGb ?? GATE_DEFAULTS.swapGrowGb;
  const { grewGb } = pressure;
  if (!(growGb > 0) || grewGb === undefined || grewGb <= growGb)
    return undefined;
  const windowSeconds =
    s.swapGrowWindowSeconds ?? GATE_DEFAULTS.swapGrowWindowSeconds;
  return { ...hold, cause: "growing", grewGb, windowSeconds };
}

export function passesSwapHold(
  e: Pick<GateEntry, "priority">,
  h: SwapHold,
): boolean {
  return !!e.priority && !h.unavailable;
}

export type SwapRead =
  | number
  | null
  | { usedGb: number | null; grewGb?: number };

export function swapHoldFor(
  entries: GateEntry[],
  s: Parameters<typeof swapHold>[1],
  read: SwapRead | undefined,
  free: number | null | undefined,
): (e: GateEntry) => SwapHold | undefined {
  const r = typeof read === "object" && read ? read : { usedGb: read };
  const grewGb = "grewGb" in r ? r.grewGb : undefined;
  const h = swapHold(entries, s, r.usedGb, { free, grewGb });
  return (e) => (h && !passesSwapHold(e, h) ? h : undefined);
}

export function gateWorkers(cores: number, cpuSlots: number): number {
  return Math.max(2, Math.floor(cores / Math.max(1, Math.floor(cpuSlots))));
}

export function grants(
  entries: GateEntry[],
  s: Pick<GateSettings, "cpuSlots"> &
    Partial<
      QueueSettings & Pick<GateSettings, "cpuHoldLoad" | "loadHoldPerCore">
    >,
  now: number = Date.now(),
  load?: number,
  cores?: number,
): string[] {
  const room = localRoom(entries, s, now);
  const held = windowHeld(entries, s.classes, now);
  const cpuHeld = !!loadHold(entries, s, load, cores);
  const out: string[] = [];
  const stopped = new Set<GateKind>();
  for (const w of queueOrder(entries, s, now)) {
    if (held.has(w.id)) continue;
    if (cpuHeld && w.kind === "cpu" && !w.priority) continue;
    if (stopped.has(w.kind)) continue;
    if (!room.fits(w)) {
      room.wait(w);
      stopped.add(w.kind);
      continue;
    }
    room.take(w);
    out.push(w.id);
  }
  return out;
}

export function gone(e: GateEntry, alive: (pid: number) => boolean): boolean {
  if (e.remote) return false;
  return !alive(e.pid) && (e.runPid === undefined || !alive(e.runPid));
}

export function lapsed(e: GateEntry, now: number): boolean {
  return !!e.remote && !(Date.parse(e.remote.leaseUntil) > now);
}

export function queuePlace(
  entries: GateEntry[],
  id: string,
  s: Partial<QueueSettings> = GATE_DEFAULTS,
  now: number = Date.now(),
): number {
  const e = entries.find((x) => x.id === id);
  if (!e) return -1;
  if (e.grantedAt) return 0;
  const queue = queueOrder(entries, s, now).filter((x) => x.kind === e.kind);
  return queue.findIndex((x) => x.id === id) + 1;
}

export function expectedEnd(e: GateEntry): number {
  return (
    t(e.grantedAt ?? e.askedAt) + e.estimateMin * (e.boxTimeScale ?? 1) * 60_000
  );
}

export function queueEnd(e: GateEntry): number {
  return (
    t(e.grantedAt ?? e.askedAt) + queueMinOf(e) * (e.boxTimeScale ?? 1) * 60_000
  );
}

export function overrun(
  e: GateEntry,
  s: Pick<GateSettings, "overrunMarginMinutes">,
  now: number,
): boolean {
  return !!e.grantedAt && now > queueEnd(e) + s.overrunMarginMinutes * 60_000;
}

export function overrunBell(
  e: GateEntry,
  s: Pick<GateSettings, "overrunBellMultiple">,
  now: number,
): boolean {
  if (!e.grantedAt) return false;
  const est = queueMinOf(e) * (e.boxTimeScale ?? 1) * 60_000;
  return now - t(e.grantedAt) > s.overrunBellMultiple * est;
}

export function expectedStart(
  entries: GateEntry[],
  id: string,
  now: number,
  s: Partial<QueueSettings> = GATE_DEFAULTS,
): number {
  const me = entries.find((e) => e.id === id);
  const alone = besideOf(s) === 0;
  const mine = (e: GateEntry) => alone || !me || e.kind === me.kind;
  const queue = queueOrder(entries, s, now).filter(mine);
  const ahead = queue.slice(
    0,
    Math.max(
      0,
      queue.findIndex((e) => e.id === id),
    ),
  );
  const n = localBrowserOf(s);
  let free: number;
  if (me?.kind === "browser" && n > 1) {
    const ends = entries
      .filter((e) => e.grantedAt && e.kind === "browser" && !e.box)
      .map((e) => Math.max(now, queueEnd(e)))
      .sort((a, b) => a - b)
      .slice(-n);
    const slots = [...Array<number>(n - ends.length).fill(now), ...ends];
    for (const w of ahead.filter((x) => x.kind === "browser")) {
      const i = slots.indexOf(Math.min(...slots));
      slots[i] = slots[i]! + queueMinOf(w) * 60_000;
    }
    free = Math.min(...slots);
  } else {
    free = Math.max(
      now,
      ...entries.filter((e) => e.grantedAt && mine(e)).map(queueEnd),
    );
    for (const w of ahead) free += queueMinOf(w) * 60_000;
  }
  const waits = releaseWaitsFor(entries, id, s, now);
  if (waits && !ahead.some((w) => w.kind === "browser")) free = waits.at;
  const win = windowHeld(entries, s.classes, now).get(id);
  return win ? Math.max(free, windowOpens(win, now)) : free;
}

export function unclaimed(e: GateEntry, now: number): boolean {
  return !!e.grantedAt && !!e.mcp?.claimBy && now > t(e.mcp.claimBy);
}

export function mcpLapsed(
  e: GateEntry,
  s: Pick<GateSettings, "mcpLapseMinutes" | "mcpGraceMinutes">,
  now: number,
): boolean {
  if (!e.mcp || !e.grantedAt || e.mcp.claimBy) return false;
  const last = t(e.mcp.renewedAt ?? e.grantedAt);
  return (
    now - last > s.mcpLapseMinutes * 60_000 &&
    now > expectedEnd(e) + s.mcpGraceMinutes * 60_000
  );
}

const ON_WORDS = new Set(["1", "yes", "on", "true"]);
const OFF_WORDS = new Set(["0", "no", "off", "false"]);

export function onOff(x: unknown): boolean | null {
  if (typeof x === "boolean") return x;
  if (typeof x === "number") return x === 1 ? true : x === 0 ? false : null;
  if (typeof x !== "string") return null;
  const t = x.trim().toLowerCase();
  return ON_WORDS.has(t) ? true : OFF_WORDS.has(t) ? false : null;
}

export const installOf = (e: {
  install?: string;
  mcp?: { install: string };
}): string | undefined => e.mcp?.install ?? e.install;
