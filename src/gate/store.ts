import { execFile, execFileSync } from "child_process";
import { saveGateSettings } from "../shared/setting-changes.js";
import { randomBytes } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { writeFileAtomic } from "../shared/atomic-write.js";
import {
  pidRunning,
  processGroupStateSync,
  recordProcessGroup,
  type GroupState,
  type RecordedProcessGroup,
} from "../shared/process/process-group.js";
import { peekVms, readVms, type VmReading } from "./vms.js";
import type { InstallMode } from "../shared/den-config.js";
import {
  browserRequiresContainerDefault,
  dockerPublished,
  installModeNow,
  ownAddresses,
  resolveName,
  type Binding,
} from "./browser-container.js";
import {
  BOX_DEFAULTS,
  BOX_NAME_RE,
  assign,
  boxCapOf,
  boxOff,
  boxRecheckSeconds,
  boxesOf,
  boxesWanted,
  checkBox,
  checkBoxDefault,
  freshNo,
  freshYes,
  parseHostOnly,
  withMemory,
  readBoxStates,
  realBoxProbe,
  writeBoxStates,
  type BoxCap,
  type BoxOff,
  type BoxProbe,
  type BoxSettings,
  type BoxState,
  type GateBox,
} from "./boxes.js";
import { boxStateOf } from "./box-state.js";
import {
  checkRunnerEntry,
  entryKey,
  runnerEntriesOf,
  type RunnerEntry,
} from "./runner-entries.js";
import {
  classOf,
  parseClassMap,
  parseClassOrder,
  parseClassWindows,
  readClasses,
} from "./classes.js";
import {
  DEFAULT_ESTIMATE_MIN,
  GATE_DEFAULTS,
  byAsked,
  expectedStart,
  gone,
  lapsed,
  mcpLapsed,
  memoryHold,
  overrun,
  passedBy,
  priorityIds,
  queueOrder,
  queuePlace,
  swapHold,
  passesSwapHold,
  unclaimed,
  type GateEntry,
  type GateKind,
  type GateSettings,
  type MachineReading,
  onOff,
} from "./rules.js";

export function gateDir(env: NodeJS.ProcessEnv = process.env): string {
  const set = env.DEN_GATE_DIR?.trim();
  if (set) return path.resolve(set);
  const home = env.HOME?.trim() || os.homedir();
  if (process.platform === "darwin")
    return path.join(
      home,
      "Library",
      "Application Support",
      "den",
      "gate-slots",
    );
  const xdg = env.XDG_STATE_HOME?.trim();
  return path.join(
    xdg || path.join(home, ".local", "state"),
    "den",
    "gate-slots",
  );
}

export type GateSettingsPatch = {
  cpu_slots?: number | null;
  cpu_slots_beside_browser?: number | null;
  cpu_slots_beside_release_browser?: number | null;
  local_browser_slots?: number | null;
  cpu_hold_load?: number | null;
  load_hold_per_core?: number | null;
  max_start_load?: number | null;
  max_start_wait_minutes?: number | null;
  reap_grace_seconds?: number | null;
  memory_free_min_percent?: number | null;
  swap_hold_gb?: number | null;
  swap_grow_gb?: number | null;
  swap_grow_window_seconds?: number | null;
  memory_reading_keep_seconds?: number | null;
  vm_memory_share?: number | null;
  overrun_margin_minutes?: number | null;
  overrun_bell_multiple?: number | null;
  remote_renew_seconds?: number | null;
  remote_lapse_seconds?: number | null;
  remote_max_slots?: number | null;
  remote_max_asks?: number | null;
  priority_max?: number | null;
  priority_pass_limit_minutes?: number | null;
  release_pass_other_kind_minutes?: number | null;
  priority_agents?: number | null;
  priority_runners?: number | null;
  claim_minutes?: number | null;
  mcp_renew_minutes?: number | null;
  mcp_lapse_minutes?: number | null;
  mcp_grace_minutes?: number | null;
  waiter_return_minutes?: number | null;
  box_check_timeout_seconds?: number | null;
  box_recheck_seconds?: number | null;
  browser_requires_container?: number | null;
  class_order?: string | null;
  class_map?: string | null;
  class_windows?: string | null;
  browser_box_default?: string | null;
  browser_host_only?: string | null;
  route_agents?: number | null;
  route_commands?: string | null;
  throwaway_sweep?: number | null;
};

export function parseRouteCommands(s: string): string[] | string {
  const out: string[] = [];
  for (const raw of s.split(",")) {
    const it = raw.trim().replace(/\s+/g, " ");
    if (!it) continue;
    if (
      it.length > 60 ||
      !/^[A-Za-z0-9._@/:-]+(?: [A-Za-z0-9._@/:-]+\*?)*$/.test(it)
    )
      return `"${it.slice(0, 40)}" is not a program name (plain words only)`;
    out.push(it);
  }
  if (out.length > 32) return "at most 32 programs";
  return out;
}

export const MEASURE_TAIL_MAX_BYTES = 1024 * 1024;
const MEASURE_CHUNK_BYTES = 64 * 1024;

export const GATE_TEXT: Record<
  | "class_order"
  | "class_map"
  | "class_windows"
  | "browser_box_default"
  | "browser_host_only"
  | "route_commands",
  (v: string) => unknown
> = {
  class_order: parseClassOrder,
  class_map: parseClassMap,
  class_windows: parseClassWindows,
  browser_box_default: checkBoxDefault,
  browser_host_only: parseHostOnly,
  route_commands: parseRouteCommands,
};
type GateNumberKey = Exclude<keyof GateSettingsPatch, keyof typeof GATE_TEXT>;

export const GATE_LIMITS: Record<
  GateNumberKey,
  { min: number; max: number; int: boolean }
> = {
  cpu_slots: { min: 1, max: 64, int: true },
  cpu_slots_beside_browser: { min: 0, max: 64, int: true },
  cpu_slots_beside_release_browser: { min: 0, max: 64, int: true },
  local_browser_slots: { min: 1, max: 64, int: true },
  cpu_hold_load: { min: 0, max: 1024, int: false },
  load_hold_per_core: { min: 0, max: 64, int: false },
  max_start_load: { min: 0, max: 1024, int: false },
  max_start_wait_minutes: { min: 0, max: 24 * 60, int: true },
  reap_grace_seconds: { min: 0, max: 600, int: true },
  memory_free_min_percent: { min: 0, max: 90, int: false },
  swap_hold_gb: { min: 0, max: 1024, int: false },
  swap_grow_gb: { min: 0, max: 1024, int: false },
  swap_grow_window_seconds: { min: 30, max: 3600, int: true },
  memory_reading_keep_seconds: { min: 0, max: 3600, int: true },
  vm_memory_share: { min: 0.1, max: 4, int: false },
  overrun_margin_minutes: { min: 0, max: 24 * 60, int: false },
  overrun_bell_multiple: { min: 1, max: 100, int: false },
  remote_renew_seconds: { min: 5, max: 3600, int: true },
  remote_lapse_seconds: { min: 10, max: 24 * 3600, int: true },
  remote_max_slots: { min: 1, max: 256, int: true },
  remote_max_asks: { min: 1, max: 256, int: true },
  priority_max: { min: 0, max: 16, int: true },
  priority_pass_limit_minutes: { min: 0, max: 24 * 60, int: false },
  release_pass_other_kind_minutes: { min: 0, max: 24 * 60, int: false },
  priority_agents: { min: 0, max: 1, int: true },
  priority_runners: { min: 0, max: 1, int: true },
  claim_minutes: { min: 1, max: 24 * 60, int: false },
  mcp_renew_minutes: { min: 1, max: 24 * 60, int: false },
  mcp_lapse_minutes: { min: 1, max: 7 * 24 * 60, int: false },
  mcp_grace_minutes: { min: 0, max: 7 * 24 * 60, int: false },
  waiter_return_minutes: { min: 0, max: 24 * 60, int: false },
  box_check_timeout_seconds: { min: 1, max: 25, int: true },
  box_recheck_seconds: { min: 1, max: 24 * 3600, int: true },
  browser_requires_container: { min: 0, max: 2, int: true },
  route_agents: { min: 0, max: 1, int: true },
  throwaway_sweep: { min: 0, max: 1, int: true },
};

export function checkGatePatch(
  v: unknown,
): { ok: true; patch: GateSettingsPatch } | { ok: false; error: string } {
  if (!v || typeof v !== "object" || Array.isArray(v))
    return { ok: false, error: "gate_slots is an object" };
  const patch: GateSettingsPatch = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    const text = GATE_TEXT[k as keyof typeof GATE_TEXT];
    if (text) {
      if (x === undefined) continue;
      if (x !== null && (typeof x !== "string" || x.length > 2000))
        return { ok: false, error: `gate_slots.${k} is text, or null` };
      const err = x ? text(x) : null;
      if (typeof err === "string")
        return { ok: false, error: `gate_slots.${k}: ${err}` };
      (patch as Record<string, unknown>)[k] = x ? x.trim() : null;
      continue;
    }
    const l = GATE_LIMITS[k as GateNumberKey];
    if (!l)
      return {
        ok: false,
        error: `gate_slots.${k} is not a setting (${[...Object.keys(GATE_LIMITS), ...Object.keys(GATE_TEXT)].join(", ")})`,
      };
    if (x === undefined) continue;
    if (k === "route_agents" && x !== null) {
      const b = onOff(x);
      if (b === null)
        return {
          ok: false,
          error: `gate_slots.${k} is on (1, true, "yes", "on") or off (0, false, "no", "off"), or null`,
        };
      patch[k] = b ? 1 : 0;
      continue;
    }
    if (
      x !== null &&
      (typeof x !== "number" ||
        !Number.isFinite(x) ||
        x < l.min ||
        x > l.max ||
        (l.int && !Number.isInteger(x)))
    )
      return {
        ok: false,
        error: `gate_slots.${k} is ${l.int ? "a whole number" : "a number"} from ${l.min} to ${l.max}, or null`,
      };
    patch[k as GateNumberKey] = x;
  }
  return { ok: true, patch };
}

export type GateEvent =
  | "asked"
  | "waits"
  | "granted"
  | "released"
  | "taken-back-gone"
  | "taken-back-lapsed"
  | "taken-back-revoked"
  | "overdue"
  | "ended-early"
  | "priority"
  | "priority-waits"
  | "passed-unclaimed"
  | "yielded"
  | "waiter-gone"
  | "reattached"
  | "stopped-leftovers"
  | "start-held"
  | "started-busy"
  | "outside"
  | "containers-removed";

export interface GateSettingChange {
  from: number | string | null;
  to: number | string | null;
}

export interface GateSettingsRow {
  at: string;
  event: "settings";
  by: string;
  changes: Record<string, GateSettingChange>;
}

export function gateSettingValue(
  s: GateSettings,
  key: string,
): number | string | null {
  const camel = key.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase());
  const v = (s as unknown as Record<string, unknown>)[camel];
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "number" || typeof v === "string") return v;
  if (Array.isArray(v)) return v.join(", ");
  return null;
}

export interface DroppedPlace {
  id: string;
  kind: GateKind;
  who: string;
  label: string;
  askedAt: string;
  at: string;
  reason: "waiter-gone";
}

function keptWaiter(
  e: GateEntry,
  s: Pick<GateSettings, "waiterReturnMinutes">,
): boolean {
  return !e.grantedAt && !e.mcp && !e.remote && s.waiterReturnMinutes > 0;
}

function median(xs: number[]): number {
  const v = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  const m = v.length % 2 ? v[mid]! : (v[mid - 1]! + v[mid]!) / 2;
  return Math.max(1, Math.round(m));
}

export interface GateEventRow {
  at: string;
  event: GateEvent;
  id: string;
  kind: GateKind;
  who: string;
  label: string;
  minutes?: number;
  behind?: string[];
  reason?: string;
  passed?: string[];
  expectedStart?: string;
  held?: {
    memory?: { free: number | null; limit: number; unavailable?: true };
    swap?: { usedGb: number | null; limitGb: number; unavailable?: true };
  };
  by?: string;
  runner?: string;
  actor?: string;
  install?: string;
  claimBy?: string;
  box?: string;
  to?: string;
  class?: string;
  machine?: string;
  hostWhy?: string;
  count?: number;
  images?: string[];
  checkout?: string;
  cmd?: string;
  signal?: "TERM" | "KILL";
  load?: number;
  limit?: number;
}

export const SLOT_ENDS: ReadonlySet<GateEvent> = new Set<GateEvent>([
  "released",
  "taken-back-gone",
  "taken-back-lapsed",
  "taken-back-revoked",
  "ended-early",
]);

export type LeftoverReason = "ended" | "folder-gone" | "parent-gone" | "gone";

interface Leftover {
  group: number;
  rec?: RecordedProcessGroup;
  boot?: number;
  id: string;
  kind: GateKind;
  who: string;
  label: string;
  cmd: string;
  reason: LeftoverReason;
  endedAt: string;
  termAt?: string;
  killAt?: string;
}

type GroupOwner = Pick<
  GateEntry,
  "id" | "kind" | "who" | "label" | "group" | "groupRec" | "boot" | "cmd"
>;

export interface GroupOps {
  record(pid: number): RecordedProcessGroup | null;
  state(rec: RecordedProcessGroup): GroupState | null;
  signal(group: number, signal: "SIGTERM" | "SIGKILL"): void;
  boot(): number;
}

const BOOT_SLACK_MIN = 2;

export const realGroups: GroupOps = {
  record: (pid) =>
    Number.isInteger(pid) && pid > 1 ? recordProcessGroup(pid) : null,
  state: (rec) => processGroupStateSync(rec),
  signal(group, signal) {
    if (!(Number.isInteger(group) && group > 1)) return;
    try {
      process.kill(-group, signal);
    } catch {
      /* empty */
    }
  },
  boot: () => Math.round((Date.now() / 1000 - os.uptime()) / 60),
};

const LEFTOVER_KEEP_MS = 60 * 60_000;

const byOf = (e: GateEntry): string =>
  e.remote
    ? `runner:${e.remote.runner}`
    : (e.actor ?? (e.agent ? "an agent" : "a person"));

const reasonOf = (r: string | undefined) =>
  r?.replace(/\s+/g, " ").trim().slice(0, 200);

const isAlive = (pid: number): boolean => pidRunning(pid);

export interface GateStoreOpts {
  dir?: string;
  now?: () => number;
  alive?: (pid: number) => boolean;
  lockWaitMs?: number;
  probe?: BoxProbe;
  platform?: NodeJS.Platform;
  containerBindings?: () => Promise<readonly Binding[]>;
  resolveHost?: (name: string) => Promise<readonly string[]>;
  installMode?: () => InstallMode;
  hostAddresses?: () => readonly string[];
  load?: () => number;
  cores?: () => number;
  groups?: GroupOps;
  free?: () => MachineReading;
  swap?: () => MachineReading;
  vms?: () => VmReading | null;
  vmsAsync?: (share: number) => Promise<VmReading>;
}

export function realLoad(env: NodeJS.ProcessEnv = process.env): number {
  const fixed = Number((env.DEN_GATE_LOAD5 ?? "").trim() || NaN);
  return Number.isFinite(fixed) ? fixed : (os.loadavg()[1] ?? 0);
}

export function freePercentFromMeminfo(text: string): number {
  const kb = (k: string) => {
    const m = new RegExp(`^${k}:\\s+(\\d+)\\s*kB`, "m").exec(text);
    return m ? Number(m[1]) : NaN;
  };
  const total = kb("MemTotal");
  const avail = kb("MemAvailable");
  return total > 0 && Number.isFinite(avail)
    ? Math.round((avail / total) * 1000) / 10
    : NaN;
}

export function realFreeMemory(
  env: NodeJS.ProcessEnv = process.env,
): MachineReading {
  const fixed = Number((env.DEN_GATE_FREE_MEM ?? "").trim() || NaN);
  if (Number.isFinite(fixed)) return fixed;
  if (!MEASURED_PLATFORMS.has(process.platform)) return null;
  const now = Date.now();
  if (freeCache && now - freeCache.at < 2_000) return freeCache.value;
  const value = readFreeMemory();
  freeCache = { at: now, value };
  return value;
}

let freeCache: { at: number; value: number } | undefined;

const gb1 = (bytes: number) => Math.round((bytes / 1024 ** 3) * 10) / 10;

export function swapGbFromSysctl(text: string): number {
  const m = /used\s*=\s*([\d.]+)([KMG])/.exec(text);
  if (!m) return NaN;
  const mult = { K: 1024, M: 1024 ** 2, G: 1024 ** 3 }[m[2] as "K" | "M" | "G"];
  return gb1(Number(m[1]) * mult);
}

export function swapGbFromMeminfo(text: string): number {
  const kb = (k: string) => {
    const m = new RegExp(`^${k}:\\s+(\\d+)\\s*kB`, "m").exec(text);
    return m ? Number(m[1]) : NaN;
  };
  const total = kb("SwapTotal");
  const free = kb("SwapFree");
  return Number.isFinite(total) && Number.isFinite(free)
    ? gb1((total - free) * 1024)
    : NaN;
}

let swapCache: { at: number; value: number } | undefined;

const MEASURED_PLATFORMS = new Set<NodeJS.Platform>(["darwin", "linux"]);

export function realSwapUsedGb(
  env: NodeJS.ProcessEnv = process.env,
): MachineReading {
  const fixed = Number((env.DEN_GATE_SWAP_GB ?? "").trim() || NaN);
  if (Number.isFinite(fixed)) return fixed;
  if (!MEASURED_PLATFORMS.has(process.platform)) return null;
  const now = Date.now();
  if (swapCache && now - swapCache.at < 2_000) return swapCache.value;
  let value = NaN;
  try {
    if (process.platform === "darwin")
      value = swapGbFromSysctl(
        execFileSync("/usr/sbin/sysctl", ["-n", "vm.swapusage"], {
          encoding: "utf-8",
          timeout: 2_000,
          stdio: ["ignore", "pipe", "ignore"],
        }),
      );
    else value = swapGbFromMeminfo(fs.readFileSync("/proc/meminfo", "utf-8"));
  } catch {
    value = NaN;
  }
  swapCache = { at: now, value };
  return value;
}

function readFreeMemory(): number {
  try {
    if (process.platform === "darwin") {
      const out = execFileSync(
        "/usr/sbin/sysctl",
        ["-n", "kern.memorystatus_level"],
        {
          encoding: "utf-8",
          timeout: 2_000,
          stdio: ["ignore", "pipe", "ignore"],
        },
      );
      const n = Number(out.trim());
      return Number.isFinite(n) && n >= 0 && n <= 100 ? n : NaN;
    }
    if (process.platform === "linux")
      return freePercentFromMeminfo(fs.readFileSync("/proc/meminfo", "utf-8"));
  } catch {
    /* empty */
  }
  return NaN;
}

function sysctlAsync(key: string): Promise<string> {
  return new Promise((res, rej) =>
    execFile(
      "/usr/sbin/sysctl",
      ["-n", key],
      { encoding: "utf-8", timeout: 2_000 },
      (err, out) => (err ? rej(err) : res(String(out))),
    ),
  );
}

async function readSwapAsync(): Promise<MachineReading> {
  if (process.platform === "darwin")
    return swapGbFromSysctl(await sysctlAsync("vm.swapusage"));
  if (process.platform === "linux")
    return swapGbFromMeminfo(
      await fs.promises.readFile("/proc/meminfo", "utf-8"),
    );
  return null;
}

async function readFreeMemoryAsync(): Promise<MachineReading> {
  if (process.platform === "darwin") {
    const n = Number((await sysctlAsync("kern.memorystatus_level")).trim());
    return Number.isFinite(n) && n >= 0 && n <= 100 ? n : NaN;
  }
  if (process.platform === "linux")
    return freePercentFromMeminfo(
      await fs.promises.readFile("/proc/meminfo", "utf-8"),
    );
  return null;
}

export interface BackgroundReadingOpts {
  everyMs?: number;
  keepMs?: number | (() => number);
  first?: MachineReading;
  now?: () => number;
}

export function backgroundReading(
  read: () => Promise<MachineReading>,
  o: BackgroundReadingOpts = {},
): () => MachineReading {
  const now = o.now ?? Date.now;
  const everyMs = o.everyMs ?? 2_000;
  const keepMs = () =>
    typeof o.keepMs === "function" ? o.keepMs() : (o.keepMs ?? 30_000);
  const primed = o.first !== undefined;
  let value: MachineReading = primed ? o.first! : NaN;
  let at = primed ? now() : -Infinity;
  let goodAt =
    primed && o.first !== null && Number.isFinite(o.first) ? at : -Infinity;
  let reading = false;
  const failed = () => {
    if (now() - goodAt > keepMs()) value = NaN;
  };
  return () => {
    if (!reading && now() - at >= everyMs) {
      reading = true;
      read()
        .then((v) => {
          if (v === null || Number.isFinite(v)) {
            value = v;
            goodAt = now();
          } else failed();
        }, failed)
        .finally(() => {
          at = now();
          reading = false;
        });
    }
    if (value !== null && Number.isFinite(value) && now() - goodAt > keepMs())
      return NaN;
    return value;
  };
}

const fixedReading = (v: string | undefined) => Number((v ?? "").trim() || NaN);

export interface ServerReadingOpts {
  prime?: () => MachineReading;
  read?: () => Promise<MachineReading>;
  keepMs?: () => number;
}

function serverReading(
  env: "DEN_GATE_SWAP_GB" | "DEN_GATE_FREE_MEM",
  prime: () => MachineReading,
  read: () => Promise<MachineReading>,
  o: ServerReadingOpts,
): () => MachineReading {
  const bg = backgroundReading(o.read ?? read, {
    first: (o.prime ?? prime)(),
    ...(o.keepMs ? { keepMs: o.keepMs } : {}),
  });
  return () => {
    const fixed = fixedReading(process.env[env]);
    return Number.isFinite(fixed) ? fixed : bg();
  };
}

export function serverSwapUsedGb(o: ServerReadingOpts = {}) {
  return serverReading("DEN_GATE_SWAP_GB", realSwapUsedGb, readSwapAsync, o);
}

export function serverFreeMemory(o: ServerReadingOpts = {}) {
  return serverReading(
    "DEN_GATE_FREE_MEM",
    realFreeMemory,
    readFreeMemoryAsync,
    o,
  );
}

export const realCores = (): number =>
  os.availableParallelism?.() ?? os.cpus().length;

function leaseTimes(renew: number, lapse: number) {
  const r = Math.floor(renew);
  return {
    remoteRenewSeconds: r,
    remoteLapseSeconds: Math.max(Math.floor(lapse), 2 * r),
  };
}

function classSettings(
  classOrder: string,
  classMap: string,
  classWindows: string,
): Partial<GateSettings> {
  const classes = readClasses(classOrder, classMap, classWindows);
  return classes ? { classes, classOrder, classMap, classWindows } : {};
}

function browserEndpointOf(kind: GateKind, v: string | undefined) {
  return kind === "browser" && v && /^[\x21-\x7e]{1,300}$/.test(v)
    ? { browserEndpoint: v }
    : {};
}

const oneLineOf = (r: string) =>
  r
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\s]+/g, " ")
    .trim()
    .slice(0, 200);

export class GatePriorityRefused extends Error {}

export class GateYieldRefused extends Error {}

export class GateFullError extends Error {}

export class GateLockBusy extends Error {
  constructor(lock: string) {
    super(`the gate-slot lock (${lock}) stayed held`);
    this.name = "GateLockBusy";
  }
}

export const GATE_LOCK_WAIT_MS = 10_000;
export const GATE_LOCK_STEP_MS = 25;

export async function gateLocked<T>(
  fn: () => T,
  o: { waitMs?: number; stepMs?: number } = {},
): Promise<T> {
  const until = Date.now() + (o.waitMs ?? GATE_LOCK_WAIT_MS);
  for (;;) {
    try {
      return fn();
    } catch (e) {
      if (!(e instanceof GateLockBusy) || Date.now() >= until) throw e;
    }
    await new Promise((r) => setTimeout(r, o.stepMs ?? GATE_LOCK_STEP_MS));
  }
}

export class GateStore {
  readonly dir: string;
  private readonly now: () => number;
  private readonly alive: (pid: number) => boolean;
  private readonly lockWaitMs: number;
  lastAskReattached = false;
  private readonly probe: BoxProbe;
  private readonly readLoad: () => number;
  private readonly readCores: () => number;
  private readonly groups: GroupOps;
  private readonly readFree: () => MachineReading;
  private readonly readSwap: () => MachineReading;
  private readonly fixedVms: (() => VmReading | null) | undefined;
  private readonly vmsAsync:
    | ((share: number) => Promise<VmReading>)
    | undefined;
  readonly platform: NodeJS.Platform;
  readonly containerBindings: () => Promise<readonly Binding[]>;
  readonly resolveHost: (name: string) => Promise<readonly string[]>;
  readonly installMode: () => InstallMode;
  readonly hostAddresses: () => readonly string[];
  logBytesRead = 0;

  constructor(o: GateStoreOpts = {}) {
    this.platform = o.platform ?? process.platform;
    this.containerBindings = o.containerBindings ?? (() => dockerPublished());
    this.resolveHost = o.resolveHost ?? ((n) => resolveName(n));
    this.installMode = o.installMode ?? installModeNow;
    this.hostAddresses = o.hostAddresses ?? ownAddresses;
    this.dir = o.dir ?? gateDir();
    this.now = o.now ?? Date.now;
    this.alive = o.alive ?? isAlive;
    this.lockWaitMs = o.lockWaitMs ?? 10_000;
    this.probe = o.probe ?? realBoxProbe;
    this.readLoad = o.load ?? (() => realLoad());
    this.readCores = o.cores ?? realCores;
    this.groups = o.groups ?? realGroups;
    this.readFree = o.free ?? (() => realFreeMemory());
    this.readSwap = o.swap ?? (() => realSwapUsedGb());
    this.fixedVms = o.vms;
    this.vmsAsync = o.vmsAsync;
  }

  swapUsedGb(): MachineReading {
    try {
      const n = this.readSwap();
      if (n === null) return null;
      return Number.isFinite(n) ? n : NaN;
    } catch {
      return NaN;
    }
  }

  swapGrewGb(usedGb: MachineReading): number | undefined {
    if (usedGb === null || !Number.isFinite(usedGb)) return undefined;
    const now = this.now();
    const windowMs = this.settings().swapGrowWindowSeconds * 1000;
    const file = path.join(this.dir, "swap-samples.json");
    let seen: [number, number][] = [];
    try {
      seen = (JSON.parse(fs.readFileSync(file, "utf-8")) as typeof seen).filter(
        ([at]) => at <= now && now - at <= windowMs,
      );
    } catch {
      seen = [];
    }
    const low = Math.min(usedGb, ...seen.map(([, gb]) => gb));
    const last = seen.at(-1);
    if (!last || now - last[0] >= windowMs / 20 || usedGb < last[1]) {
      try {
        fs.mkdirSync(this.dir, { recursive: true });
        writeFileAtomic(file, JSON.stringify([...seen, [now, usedGb]]) + "\n");
      } catch {
        /* empty */
      }
    }
    return Math.round((usedGb - low) * 10) / 10;
  }

  vms(): VmReading | null {
    try {
      if (this.fixedVms) return this.fixedVms();
      if (process.env.DEN_GATE_VMS === "0") return null;
      return peekVms(this.settings().vmMemoryShare, this.vmsAsync);
    } catch {
      return null;
    }
  }

  vmsNow(): VmReading | null {
    try {
      if (this.fixedVms) return this.fixedVms();
      if (process.env.DEN_GATE_VMS === "0") return null;
      return readVms(this.settings().vmMemoryShare);
    } catch {
      return null;
    }
  }

  freeMemory(): MachineReading {
    try {
      const n = this.readFree();
      if (n === null) return null;
      return Number.isFinite(n) ? n : NaN;
    } catch {
      return NaN;
    }
  }

  cores(): number {
    try {
      const n = this.readCores();
      return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
    } catch {
      return 1;
    }
  }

  load(): number {
    try {
      const n = this.readLoad();
      return Number.isFinite(n) ? n : NaN;
    } catch {
      return NaN;
    }
  }

  private get slots() {
    return path.join(this.dir, "slots");
  }

  clock(): number {
    return this.now();
  }

  settings(
    patch?: GateSettingsPatch,
  ): GateSettings & BoxSettings {
    try {
      let v: Record<string, unknown>;
      try {
        v = JSON.parse(
          fs.readFileSync(path.join(this.dir, "settings.json"), "utf-8"),
        ) as Record<string, unknown>;
      } catch (e) {
        if (!patch) throw e;
        v = {};
      }
      if (patch) {
        v = { ...v };
        for (const [k, x] of Object.entries(patch)) {
          if (x === null) delete v[k];
          else if (x !== undefined) v[k] = x;
        }
      }
      const text = (k: keyof typeof GATE_TEXT) =>
        typeof v[k] === "string" ? (v[k] as string) : "";
      const num = (k: GateNumberKey, d: number) => {
        const n = v[k];
        const l = GATE_LIMITS[k];
        return typeof n === "number" &&
          Number.isFinite(n) &&
          n >= l.min &&
          n <= l.max
          ? n
          : d;
      };
      return {
        cpuSlots: Math.floor(num("cpu_slots", GATE_DEFAULTS.cpuSlots)),
        cpuSlotsBesideBrowser: Math.floor(
          num("cpu_slots_beside_browser", GATE_DEFAULTS.cpuSlotsBesideBrowser),
        ),
        cpuSlotsBesideReleaseBrowser: Math.floor(
          num(
            "cpu_slots_beside_release_browser",
            GATE_DEFAULTS.cpuSlotsBesideReleaseBrowser,
          ),
        ),
        localBrowserSlots: Math.floor(
          num("local_browser_slots", GATE_DEFAULTS.localBrowserSlots),
        ),
        cpuHoldLoad: num("cpu_hold_load", GATE_DEFAULTS.cpuHoldLoad),
        loadHoldPerCore: num(
          "load_hold_per_core",
          GATE_DEFAULTS.loadHoldPerCore,
        ),
        maxStartLoad: num("max_start_load", GATE_DEFAULTS.maxStartLoad),
        maxStartWaitMinutes: num(
          "max_start_wait_minutes",
          GATE_DEFAULTS.maxStartWaitMinutes,
        ),
        reapGraceSeconds: num(
          "reap_grace_seconds",
          GATE_DEFAULTS.reapGraceSeconds,
        ),
        memoryFreeMinPercent: num(
          "memory_free_min_percent",
          GATE_DEFAULTS.memoryFreeMinPercent,
        ),
        vmMemoryShare: num("vm_memory_share", GATE_DEFAULTS.vmMemoryShare),
        swapHoldGb: num("swap_hold_gb", GATE_DEFAULTS.swapHoldGb),
        swapGrowGb: num("swap_grow_gb", GATE_DEFAULTS.swapGrowGb),
        swapGrowWindowSeconds: num(
          "swap_grow_window_seconds",
          GATE_DEFAULTS.swapGrowWindowSeconds,
        ),
        memoryReadingKeepSeconds: num(
          "memory_reading_keep_seconds",
          GATE_DEFAULTS.memoryReadingKeepSeconds,
        ),
        overrunMarginMinutes: num(
          "overrun_margin_minutes",
          GATE_DEFAULTS.overrunMarginMinutes,
        ),
        overrunBellMultiple: num(
          "overrun_bell_multiple",
          GATE_DEFAULTS.overrunBellMultiple,
        ),
        ...leaseTimes(
          num("remote_renew_seconds", GATE_DEFAULTS.remoteRenewSeconds),
          num("remote_lapse_seconds", GATE_DEFAULTS.remoteLapseSeconds),
        ),
        remoteMaxSlots: Math.floor(
          num("remote_max_slots", GATE_DEFAULTS.remoteMaxSlots),
        ),
        remoteMaxAsks: Math.floor(
          num("remote_max_asks", GATE_DEFAULTS.remoteMaxAsks),
        ),
        priorityMax: Math.floor(num("priority_max", GATE_DEFAULTS.priorityMax)),
        priorityPassLimitMinutes: num(
          "priority_pass_limit_minutes",
          GATE_DEFAULTS.priorityPassLimitMinutes,
        ),
        releasePassOtherKindMinutes: num(
          "release_pass_other_kind_minutes",
          GATE_DEFAULTS.releasePassOtherKindMinutes,
        ),
        priorityAgents:
          num("priority_agents", GATE_DEFAULTS.priorityAgents ? 1 : 0) === 1,
        priorityRunners:
          num("priority_runners", GATE_DEFAULTS.priorityRunners ? 1 : 0) === 1,
        claimMinutes: num("claim_minutes", GATE_DEFAULTS.claimMinutes),
        mcpRenewMinutes: num(
          "mcp_renew_minutes",
          GATE_DEFAULTS.mcpRenewMinutes,
        ),
        mcpLapseMinutes: num(
          "mcp_lapse_minutes",
          GATE_DEFAULTS.mcpLapseMinutes,
        ),
        mcpGraceMinutes: num(
          "mcp_grace_minutes",
          GATE_DEFAULTS.mcpGraceMinutes,
        ),
        waiterReturnMinutes: num(
          "waiter_return_minutes",
          GATE_DEFAULTS.waiterReturnMinutes,
        ),
        boxCheckTimeoutSeconds: num(
          "box_check_timeout_seconds",
          BOX_DEFAULTS.boxCheckTimeoutSeconds,
        ),
        boxRecheckSeconds: num(
          "box_recheck_seconds",
          BOX_DEFAULTS.boxRecheckSeconds,
        ),
        browserRequiresContainer:
          num(
            "browser_requires_container",
            browserRequiresContainerDefault(this.platform) ? 1 : 0,
          ) >= 1,
        browserContainerStrict: num("browser_requires_container", 0) === 2,
        browserBoxDefault:
          text("browser_box_default").trim() === "local" ? "local" : "any",
        browserHostOnly: text("browser_host_only"),
        routeAgents: onOff(v.route_agents) ?? GATE_DEFAULTS.routeAgents,
        throwawaySweep:
          num("throwaway_sweep", GATE_DEFAULTS.throwawaySweep ? 1 : 0) !== 0,
        routeCommands: (() => {
          const l = parseRouteCommands(text("route_commands"));
          return typeof l === "string" || !l.length
            ? [...GATE_DEFAULTS.routeCommands]
            : l;
        })(),
        ...classSettings(
          text("class_order"),
          text("class_map"),
          text("class_windows"),
        ),
      };
    } catch {
      return {
        ...GATE_DEFAULTS,
        ...BOX_DEFAULTS,
        browserRequiresContainer: browserRequiresContainerDefault(
          this.platform,
        ),
      };
    }
  }

  writeSettings(patch: GateSettingsPatch, by = "unknown"): void {
    this.locked(() => this.writeSettingsLocked(patch, by));
  }

  private writeSettingsLocked(patch: GateSettingsPatch, by: string): void {
    const before = this.settings();
    this.writeSettingsFile(patch, by === "unknown" ? undefined : by);
    const after = this.settings();
    const changes: Record<string, GateSettingChange> = {};
    for (const k of Object.keys(patch)) {
      const from = gateSettingValue(before, k);
      const to = gateSettingValue(after, k);
      if (from !== to) changes[k] = { from, to };
    }
    if (!Object.keys(changes).length) return;
    fs.mkdirSync(this.dir, { recursive: true });
    const row: GateSettingsRow = {
      at: new Date(this.now()).toISOString(),
      event: "settings",
      by,
      changes,
    };
    fs.appendFileSync(this.eventsFile, JSON.stringify(row) + "\n");
  }

  settingsChanges(): GateSettingsRow[] {
    return this.logRows().filter(
      (r): r is GateSettingsRow => r.event === "settings",
    );
  }

  private writeSettingsFile(patch: GateSettingsPatch, by?: string): void {
    const file = path.join(this.dir, "settings.json");
    let cur: Record<string, unknown> = {};
    try {
      cur = JSON.parse(fs.readFileSync(file, "utf-8")) as Record<
        string,
        unknown
      >;
    } catch {
      /* empty */
    }
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) delete cur[k];
      else if (v !== undefined) cur[k] = v;
    }
    saveGateSettings(this.dir, cur, by);
  }

  get eventsFile(): string {
    return path.join(this.dir, "events.jsonl");
  }

  private record(e: GateEntry, row: Partial<GateEventRow>): string {
    fs.mkdirSync(this.dir, { recursive: true });
    const at = new Date(this.now()).toISOString();
    const cls = classOf(e, this.settings().classes);
    const full = {
      at,
      id: e.id,
      kind: e.kind,
      who: e.who,
      label: e.label,
      ...(e.remote ? { runner: e.remote.runner } : {}),
      ...(e.mcp ? { actor: e.actor, install: e.mcp.install } : {}),
      ...(e.box ? { box: e.box } : {}),
      ...(cls ? { class: cls } : {}),
      ...(e.checkout ? { checkout: e.checkout } : {}),
      ...row,
    };
    fs.appendFileSync(this.eventsFile, JSON.stringify(full) + "\n");
    return at;
  }

  outsideToday(): { who: string; count: number }[] {
    const t = new Date(this.now());
    const since = new Date(
      t.getFullYear(),
      t.getMonth(),
      t.getDate(),
    ).getTime();
    const counts = new Map<string, number>();
    for (const r of this.events()) {
      if (r.event !== "outside") continue;
      const at = Date.parse(r.at);
      if (!(at >= since)) continue;
      counts.set(r.who, (counts.get(r.who) ?? 0) + 1);
    }
    return [...counts]
      .map(([who, count]) => ({ who, count }))
      .sort((a, b) => b.count - a.count || a.who.localeCompare(b.who));
  }

  noteContainersRemoved(
    id: string,
    r: { count: number; images: string[] },
  ): void {
    this.locked(() => {
      const last = this.events()
        .filter((x) => x.id === id)
        .at(-1);
      fs.mkdirSync(this.dir, { recursive: true });
      const row: GateEventRow = {
        at: new Date(this.now()).toISOString(),
        event: "containers-removed",
        id,
        kind: last?.kind ?? (id.startsWith("browser-") ? "browser" : "cpu"),
        who: last?.who ?? "",
        label: last?.label ?? "",
        count: r.count,
        images: r.images,
      };
      fs.appendFileSync(this.eventsFile, JSON.stringify(row) + "\n");
    });
  }

  lastEndFor(checkout: string): number | null {
    let last: number | null = null;
    for (const r of this.events()) {
      if (r.checkout !== checkout || !SLOT_ENDS.has(r.event)) continue;
      const t = Date.parse(r.at);
      if (Number.isFinite(t) && (last === null || t > last)) last = t;
    }
    return last;
  }

  events(): GateEventRow[] {
    return this.logRows().filter(
      (r): r is GateEventRow => r.event !== "settings",
    );
  }

  private logRows(): (GateEventRow | GateSettingsRow)[] {
    try {
      return fs
        .readFileSync(this.eventsFile, "utf-8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l) as GateEventRow | GateSettingsRow);
    } catch {
      return [];
    }
  }

  private keptPlaceFor(o: {
    kind: GateKind;
    who: string;
    label: string;
    pid: number;
    where?: string;
    mcp?: { install: string };
  }): GateEntry | null {
    if (o.mcp) return null;
    const s = this.settings();
    const now = this.now();
    const who = o.who.slice(0, 200);
    const label = o.label.slice(0, 120);
    const where = (whereOf(o.kind, o.where) as { where?: string }).where;
    const e = this.readAll()
      .filter(
        (x) =>
          x.kind === o.kind &&
          x.who === who &&
          x.label === label &&
          x.where === where &&
          keptWaiter(x, s) &&
          (x.orphanedAt || gone(x, this.alive)),
      )
      .sort((a, b) => a.askedAt.localeCompare(b.askedAt))[0];
    if (!e) return null;
    if (
      e.orphanedAt &&
      now - Date.parse(e.orphanedAt) > s.waiterReturnMinutes * 60_000
    )
      return null;
    e.pid = o.pid;
    delete e.runPid;
    delete e.orphanedAt;
    this.write(e);
    this.record(e, { event: "reattached" });
    return this.settle().find((x) => x.id === e.id) ?? e;
  }

  private get droppedFile(): string {
    return path.join(this.dir, "dropped.json");
  }

  private readDropped(): DroppedPlace[] {
    try {
      const v = JSON.parse(fs.readFileSync(this.droppedFile, "utf-8"));
      return Array.isArray(v) ? (v as DroppedPlace[]) : [];
    } catch {
      return [];
    }
  }

  private noteDropped(e: GateEntry, at: string): void {
    const day = this.now() - 24 * 60 * 60_000;
    const kept = this.readDropped().filter((d) => Date.parse(d.at) > day);
    kept.push({
      id: e.id,
      kind: e.kind,
      who: e.who,
      label: e.label,
      askedAt: e.askedAt,
      at,
      reason: "waiter-gone",
    });
    writeFileAtomic(this.droppedFile, JSON.stringify(kept.slice(-50)) + "\n");
  }

  droppedFor(
    e: Pick<GateEntry, "kind" | "who" | "label">,
  ): DroppedPlace | null {
    return this.locked(() => {
      const all = this.readDropped();
      const i = all.findIndex(
        (d) => d.kind === e.kind && d.who === e.who && d.label === e.label,
      );
      if (i < 0) return null;
      const [d] = all.splice(i, 1);
      writeFileAtomic(this.droppedFile, JSON.stringify(all) + "\n");
      return d!;
    });
  }

  private locked<T>(fn: () => T): T {
    const lock = path.join(this.dir, "lock");
    fs.mkdirSync(this.dir, { recursive: true });
    const until = Date.now() + this.lockWaitMs;
    for (;;) {
      try {
        fs.mkdirSync(lock);
        try {
          fs.writeFileSync(path.join(lock, "pid"), String(process.pid));
        } catch {
          /* empty */
        }
        break;
      } catch (e) {
        if ((e as { code?: string }).code !== "EEXIST") throw e;
        let tookBack = false;
        try {
          if (
            Date.now() - fs.statSync(lock).mtimeMs > 30_000 ||
            this.holderGone(lock)
          ) {
            fs.rmSync(lock, { recursive: true, force: true });
            tookBack = true;
          }
        } catch {
          /* empty */
        }
        if (tookBack) continue;
        if (Date.now() >= until) throw new GateLockBusy(lock);
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
      }
    }
    try {
      return fn();
    } finally {
      try {
        fs.rmSync(lock, { recursive: true, force: true });
      } catch {
        /* empty */
      }
    }
  }

  private holderGone(lock: string): boolean {
    let pid = 0;
    try {
      pid = Number(fs.readFileSync(path.join(lock, "pid"), "utf-8").trim());
    } catch {
      return false;
    }
    return Number.isInteger(pid) && pid > 0 && !this.alive(pid);
  }

  private readAll(): GateEntry[] {
    let names: string[] = [];
    try {
      names = fs.readdirSync(this.slots).filter((n) => n.endsWith(".json"));
    } catch {
      return [];
    }
    const out: GateEntry[] = [];
    for (const n of names) {
      try {
        out.push(
          JSON.parse(
            fs.readFileSync(path.join(this.slots, n), "utf-8"),
          ) as GateEntry,
        );
      } catch {
        /* empty */
      }
    }
    return out;
  }

  liveIds(): Set<string> | null {
    const all = this.liveSlots();
    return all && new Set(all.map((e) => e.id));
  }

  liveSlots(): { id: string; checkout?: string }[] | null {
    this.list();
    let names: string[];
    try {
      names = fs.readdirSync(this.slots).filter((n) => n.endsWith(".json"));
    } catch {
      return null;
    }
    const out: { id: string; checkout?: string }[] = [];
    for (const n of names) {
      let text: string;
      try {
        text = fs.readFileSync(path.join(this.slots, n), "utf-8");
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") continue;
        return null;
      }
      try {
        const e = JSON.parse(text) as Partial<GateEntry>;
        if (typeof e.id !== "string") return null;
        out.push({
          id: e.id,
          ...(typeof e.checkout === "string" ? { checkout: e.checkout } : {}),
        });
      } catch {
        return null;
      }
    }
    return out;
  }

  private file(id: string) {
    if (!/^[a-z0-9-]{1,64}$/.test(id)) throw new Error(`not a slot id: ${id}`);
    return path.join(this.slots, `${id}.json`);
  }

  private write(e: GateEntry) {
    writeFileAtomic(this.file(e.id), JSON.stringify(e));
  }

  private remove(id: string) {
    try {
      fs.unlinkSync(this.file(id));
    } catch {
      /* empty */
    }
  }

  private heldFor(e: GateEntry, now: number) {
    return e.grantedAt
      ? { minutes: (now - Date.parse(e.grantedAt)) / 60_000 }
      : {};
  }

  private settle(claimNow?: string): GateEntry[] {
    const s = this.settings();
    const now = this.now();
    const at = new Date(now).toISOString();
    const entries: GateEntry[] = [];
    for (const e of this.readAll()) {
      const lapse = lapsed(e, now) || mcpLapsed(e, s, now);
      if (!lapse && !e.orphanedAt && !gone(e, this.alive)) {
        entries.push(e);
        continue;
      }
      if (!lapse && e.id !== claimNow && keptWaiter(e, s)) {
        if (!e.orphanedAt) {
          e.orphanedAt = at;
          this.write(e);
          this.record(e, { event: "waiter-gone" });
        }
        if (now - Date.parse(e.orphanedAt) <= s.waiterReturnMinutes * 60_000) {
          entries.push(e);
          continue;
        }
      }
      this.remove(e.id);
      if (!lapse) this.noteGroup(e, "gone");
      const why = !lapse && e.orphanedAt ? "waiter-gone" : undefined;
      this.record(e, {
        event: lapse ? "taken-back-lapsed" : "taken-back-gone",
        ...this.heldFor(e, now),
        ...(why ? { reason: why } : {}),
      });
      if (why) this.noteDropped(e, at);
    }
    if (entries.some((x) => !x.grantedAt))
      for (const e of entries) {
        if (!unclaimed(e, now)) continue;
        this.record(e, { event: "passed-unclaimed", ...this.heldFor(e, now) });
        delete e.grantedAt;
        delete e.flaggedAt;
        delete e.mcp!.claimBy;
        delete e.box;
        delete e.boxTimeScale;
        e.askedAt = at;
        this.write(e);
      }
    for (const id of priorityIds(entries, s)) {
      const e = entries.find((x) => x.id === id)!;
      if (!e.priority || e.priority.at) continue;
      e.priority = { ...e.priority, at };
      this.write(e);
      this.record(e, {
        event: "priority",
        by: byOf(e),
        reason: e.priority.reason,
        passed: passedBy(entries, e.id, s, now),
      });
    }
    const caps = this.boxCaps(now);
    const live = entries.filter((x) => !x.orphanedAt);
    const swapGb = this.swapUsedGb();
    for (const g of assign(
      live,
      s,
      now,
      caps.caps,
      this.load(),
      this.cores(),
      this.freeMemory(),
      swapGb,
      this.swapGrewGb(swapGb),
    )) {
      const e = entries.find((x) => x.id === g.id)!;
      e.grantedAt = at;
      if (e.mcp)
        e.mcp =
          e.id === claimNow
            ? { install: e.mcp.install, renewedAt: at }
            : {
                install: e.mcp.install,
                claimBy: new Date(now + s.claimMinutes * 60_000).toISOString(),
              };
      if (g.box) this.onBox(e, g.box, caps);
      this.write(e);
      this.record(e, {
        event: "granted",
        minutes: (now - Date.parse(e.askedAt)) / 60_000,
        ...(e.mcp?.claimBy ? { claimBy: e.mcp.claimBy } : {}),
        ...(e.kind === "browser" ? { machine: e.box ?? "local" } : {}),
        ...(e.hostWhy ? { hostWhy: e.hostWhy } : {}),
      });
    }
    if (caps.used) writeBoxStates(this.dir, caps.states);
    for (const e of entries) {
      if (e.flaggedAt || !overrun(e, s, now)) continue;
      e.flaggedAt = at;
      this.write(e);
      this.record(e, { event: "overdue", ...this.heldFor(e, now) });
    }
    this.sweep(s, now);
    return [
      ...entries.filter((e) => e.grantedAt).sort(byAsked),
      ...queueOrder(entries, s, now),
    ];
  }

  list(): GateEntry[] {
    return this.locked(() => this.settle());
  }

  measured(o: {
    kind: GateKind;
    label: string;
    who: string;
    actor?: string;
  }): { minutes: number; from: "label" | "actor" } | null {
    const label: number[] = [];
    const mine: number[] = [];
    this.tailRows((r) => {
      if (r.event !== "released" || typeof r.minutes !== "number") return true;
      if (r.kind !== o.kind) return true;
      if (r.label === o.label && label.length < 10) label.push(r.minutes);
      if (
        mine.length < 10 &&
        (r.who === o.who || (!!o.actor && r.actor === o.actor))
      )
        mine.push(r.minutes);
      return label.length < 10;
    });
    if (label.length >= 3) return { minutes: median(label), from: "label" };
    return mine.length ? { minutes: median(mine), from: "actor" } : null;
  }

  private tailRows(visit: (r: GateEventRow | GateSettingsRow) => boolean) {
    let fd: number;
    try {
      fd = fs.openSync(this.eventsFile, "r");
    } catch {
      return;
    }
    try {
      let pos = fs.fstatSync(fd).size;
      const floor = Math.max(0, pos - MEASURE_TAIL_MAX_BYTES);
      let rest = Buffer.alloc(0);
      while (pos > floor) {
        const n = Math.min(MEASURE_CHUNK_BYTES, pos - floor);
        pos -= n;
        const chunk = Buffer.alloc(n);
        fs.readSync(fd, chunk, 0, n, pos);
        this.logBytesRead += n;
        const buf = Buffer.concat([chunk, rest]);
        let end = buf.length;
        let nl = buf.lastIndexOf(0x0a, end - 1);
        while (nl >= 0) {
          const l = buf.subarray(nl + 1, end).toString("utf-8");
          if (l && !this.visitLine(l, visit)) return;
          end = nl;
          nl = end > 0 ? buf.lastIndexOf(0x0a, end - 1) : -1;
        }
        rest = buf.subarray(0, end);
        if (pos === 0 && rest.length) {
          this.visitLine(rest.toString("utf-8"), visit);
          return;
        }
      }
    } finally {
      fs.closeSync(fd);
    }
  }

  private visitLine(
    l: string,
    visit: (r: GateEventRow | GateSettingsRow) => boolean,
  ): boolean {
    let r: GateEventRow | GateSettingsRow;
    try {
      r = JSON.parse(l) as GateEventRow | GateSettingsRow;
    } catch {
      return true;
    }
    return visit(r);
  }

  private estimateOf(o: {
    kind: GateKind;
    label: string;
    who: string;
    actor?: string;
    estimateMin?: number;
  }): Pick<
    GateEntry,
    "estimateMin" | "estimateFrom" | "expectedMin" | "expectedFrom" | "padded"
  > {
    const m = this.measured({
      kind: o.kind,
      label: o.label.slice(0, 120),
      who: o.who.slice(0, 200),
      ...(o.actor ? { actor: o.actor } : {}),
    });
    if (o.estimateMin === undefined)
      return m
        ? { estimateMin: m.minutes, estimateFrom: m.from }
        : { estimateMin: DEFAULT_ESTIMATE_MIN, estimateFrom: "default" };
    if (m && o.estimateMin > 2 * m.minutes)
      return {
        estimateMin: o.estimateMin,
        estimateFrom: "given",
        expectedMin: m.minutes,
        expectedFrom: m.from,
        padded: true,
      };
    return { estimateMin: o.estimateMin, estimateFrom: "given" };
  }

  get(id: string): GateEntry | null {
    return this.list().find((e) => e.id === id) ?? null;
  }

  ask(o: {
    kind: GateKind;
    who: string;
    label: string;
    pid: number;
    estimateMin?: number;
    agent?: boolean;
    actor?: string;
    priority?: { reason: string };
    mcp?: { install: string };
    where?: string;
    pwVersion?: string;
    project?: string;
    browserEndpoint?: string;
    hostWhy?: string;
    onlyBoxes?: string[];
    boxesOnly?: boolean;
    checkout?: string;
  }): GateEntry {
    const reason = reasonOf(o.priority?.reason);
    if (o.priority && !reason)
      throw new GatePriorityRefused("a priority ask needs a reason");
    return this.locked(() => {
      if (reason && o.agent && !this.settings().priorityAgents)
        throw new GatePriorityRefused(
          "only a person may ask for release priority on this machine (Settings, gate priority)",
        );
      const back = this.keptPlaceFor(o);
      this.lastAskReattached = !!back;
      if (back) return back;
      const e: GateEntry = {
        id: `${o.kind}-${randomBytes(5).toString("hex")}`,
        kind: o.kind,
        who: o.who.slice(0, 200),
        ...(o.project ? { project: o.project.slice(0, 120) } : {}),
        ...(o.checkout && /^[0-9a-f]{12}$/.test(o.checkout)
          ? { checkout: o.checkout }
          : {}),
        label: o.label.slice(0, 120),
        pid: o.pid,
        askedAt: new Date(this.now()).toISOString(),
        ...this.estimateOf(o),
        ...(o.agent ? { agent: true } : {}),
        ...(o.actor && /^agent:[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(o.actor)
          ? { actor: o.actor }
          : {}),
        ...(reason ? { priority: { for: "release" as const, reason } } : {}),
        ...(o.mcp ? { mcp: { install: o.mcp.install.slice(0, 512) } } : {}),
        ...whereOf(o.kind, o.where),
        ...(o.pwVersion && /^[0-9A-Za-z.-]{1,48}$/.test(o.pwVersion)
          ? { pwVersion: o.pwVersion }
          : {}),
        ...browserEndpointOf(o.kind, o.browserEndpoint),
        ...(o.kind === "browser" && o.hostWhy
          ? { hostWhy: oneLineOf(o.hostWhy) }
          : {}),
        ...(o.kind === "browser" && o.where === "any" && o.onlyBoxes
          ? {
              onlyBoxes: o.onlyBoxes
                .filter((n) => BOX_NAME_RE.test(n))
                .slice(0, 64),
            }
          : {}),
        ...(o.kind === "browser" && o.where === "any" && o.boxesOnly
          ? { boxesOnly: true as const }
          : {}),
      };
      fs.mkdirSync(this.slots, { recursive: true });
      writeFileAtomic(this.file(e.id), JSON.stringify(e), { exclusive: true });
      return this.afterAsk(e);
    });
  }

  private afterAsk(e: GateEntry): GateEntry {
    this.record(e, { event: "asked" });
    const all = this.settle(e.id);
    const now = all.find((x) => x.id === e.id) ?? e;
    if (now.priority && !now.priority.at && !now.grantedAt)
      this.record(now, {
        event: "priority-waits",
        reason: now.priority.reason,
        behind: all
          .filter((x) => x.kind === now.kind && !x.grantedAt && x.priority?.at)
          .map((x) => x.id),
      });
    if (!now.grantedAt) {
      const set = this.settings();
      const mem = memoryHold(all, set, this.freeMemory());
      const swapGb = this.swapUsedGb();
      const swap = swapHold(all, set, swapGb, {
        free: this.freeMemory(),
        grewGb: this.swapGrewGb(swapGb),
      });
      const sw = swap && !passesSwapHold(now, swap) ? swap : undefined;
      const here = !now.where || now.where === "local" || now.where === "any";
      const held =
        here && (mem || sw)
          ? {
              ...(mem
                ? {
                    memory: mem.unavailable
                      ? {
                          free: null,
                          limit: mem.limit,
                          unavailable: true as const,
                        }
                      : { free: Math.round(mem.free), limit: mem.limit },
                  }
                : {}),
              ...(sw
                ? {
                    swap: sw.unavailable
                      ? {
                          usedGb: null,
                          limitGb: sw.limitGb,
                          unavailable: true as const,
                        }
                      : { usedGb: sw.usedGb, limitGb: sw.limitGb },
                  }
                : {}),
            }
          : undefined;
      this.record(now, {
        event: "waits",
        behind: all.filter((x) => x.grantedAt).map((x) => x.id),
        expectedStart: new Date(
          expectedStart(all, e.id, this.now(), set),
        ).toISOString(),
        ...(held ? { held } : {}),
      });
    }
    return now;
  }

  askRemote(o: {
    kind: GateKind;
    who: string;
    label: string;
    estimateMin: number;
    runner: string;
    tokenId: string;
    priority?: { reason: string };
    where?: string;
    browserEndpoint?: string;
    boxesOnly?: boolean;
  }): GateEntry {
    const reason = reasonOf(o.priority?.reason);
    if (o.priority && !reason)
      throw new GatePriorityRefused("a priority ask needs a reason");
    return this.locked(() => {
      if (reason && !this.settings().priorityRunners)
        throw new GatePriorityRefused(
          "CI runners may not ask for release priority on this machine (Settings, gate priority); ask without it to wait in the normal queue",
        );
      const max = this.settings().remoteMaxSlots;
      if (
        this.readAll().filter((x) => x.remote?.tokenId === o.tokenId).length >=
        max
      )
        throw new GateFullError(
          `this runner has ${max} gate slots already (held or waiting); release one, or raise the limit in Settings`,
        );
      const e: GateEntry = {
        id: `${o.kind}-${randomBytes(5).toString("hex")}`,
        kind: o.kind,
        who: o.who.slice(0, 200),
        label: o.label.slice(0, 120),
        pid: 0,
        askedAt: new Date(this.now()).toISOString(),
        estimateMin: o.estimateMin,
        ...whereOf(o.kind, o.where),
        ...browserEndpointOf(o.kind, o.browserEndpoint),
        ...(o.kind === "browser" && o.where === "any" && o.boxesOnly
          ? { boxesOnly: true as const }
          : {}),
        remote: {
          runner: o.runner.slice(0, 64),
          tokenId: o.tokenId,
          leaseUntil: this.leaseEnd(),
        },
        ...(reason ? { priority: { for: "release" as const, reason } } : {}),
      };
      fs.mkdirSync(this.slots, { recursive: true });
      writeFileAtomic(this.file(e.id), JSON.stringify(e), { exclusive: true });
      return this.afterAsk(e);
    });
  }

  private leaseEnd(): string {
    return new Date(
      this.now() + this.settings().remoteLapseSeconds * 1000,
    ).toISOString();
  }

  renew(id: string, tokenId: string): GateEntry | null {
    return this.locked(() => {
      const all = this.settle();
      const e = all.find((x) => x.id === id);
      if (!e?.remote || e.remote.tokenId !== tokenId) return null;
      e.remote = { ...e.remote, leaseUntil: this.leaseEnd() };
      this.write(e);
      return e;
    });
  }

  takeBackToken(tokenId: string): number {
    return this.locked(() => {
      const mine = this.readAll().filter((x) => x.remote?.tokenId === tokenId);
      const now = this.now();
      for (const e of mine) {
        this.remove(e.id);
        this.record(e, {
          event: "taken-back-revoked",
          ...this.heldFor(e, now),
        });
      }
      if (mine.length) this.settle();
      return mine.length;
    });
  }

  peekAll(): GateEntry[] {
    const s = this.settings();
    const now = this.now();
    return this.readAll().filter((e) => {
      if (lapsed(e, now) || mcpLapsed(e, s, now)) return false;
      if (!e.orphanedAt && !gone(e, this.alive)) return true;
      return (
        keptWaiter(e, s) &&
        now - (e.orphanedAt ? Date.parse(e.orphanedAt) : now) <=
          s.waiterReturnMinutes * 60_000
      );
    });
  }

  peek(id: string): GateEntry | null {
    try {
      return JSON.parse(fs.readFileSync(this.file(id), "utf-8")) as GateEntry;
    } catch {
      return null;
    }
  }

  releaseRemote(id: string, tokenId: string): boolean {
    return this.locked(() => {
      const e = this.readAll().find((x) => x.id === id);
      if (!e?.remote || e.remote.tokenId !== tokenId) return false;
      this.remove(id);
      this.record(e, { event: "released", ...this.heldFor(e, this.now()) });
      this.settle();
      return true;
    });
  }

  renewMcp(id: string): GateEntry | null {
    return this.locked(() => {
      const e = this.settle().find((x) => x.id === id);
      if (!e?.mcp) return null;
      if (!e.grantedAt) return e;
      e.mcp = {
        install: e.mcp.install,
        renewedAt: new Date(this.now()).toISOString(),
      };
      this.write(e);
      return e;
    });
  }

  eventsFrom(from: number): { rows: GateEventRow[]; next: number } {
    let buf: Buffer;
    try {
      buf = fs.readFileSync(this.eventsFile);
    } catch {
      return { rows: [], next: 0 };
    }
    const start = from > buf.length ? 0 : from;
    const end = buf.lastIndexOf(0x0a) + 1;
    if (end <= start) return { rows: [], next: start };
    const rows: GateEventRow[] = [];
    for (const l of buf.subarray(start, end).toString("utf-8").split("\n")) {
      if (!l) continue;
      try {
        rows.push(JSON.parse(l) as GateEventRow);
      } catch {
        /* empty */
      }
    }
    return { rows, next: end };
  }

  eventsEnd(): number {
    try {
      return fs.statSync(this.eventsFile).size;
    } catch {
      return 0;
    }
  }

  place(id: string): number {
    return queuePlace(this.list(), id, this.settings(), this.now());
  }

  setRunPid(
    id: string,
    runPid: number,
    o: { group?: number; cmd?: string } = {},
  ): void {
    this.locked(() => {
      const e = this.readAll().find((x) => x.id === id);
      if (!e) return;
      e.runPid = runPid;
      const rec =
        o.group !== undefined && o.group > 1
          ? this.groups.record(o.group)
          : null;
      if (rec) {
        e.group = rec.pgid;
        e.groupRec = rec;
        e.boot = this.groups.boot();
      }
      if (o.cmd) e.cmd = path.basename(o.cmd).slice(0, 60);
      this.write(e);
    });
  }

  release(
    id: string,
    o: { reason?: Exclude<LeftoverReason, "gone">; reap?: boolean } = {},
  ): boolean {
    return this.locked(() => {
      const e = this.readAll().find((x) => x.id === id);
      if (!e) return false;
      this.remove(id);
      this.record(e, {
        event: "released",
        ...this.heldFor(e, this.now()),
        ...(o.reason && o.reason !== "ended" ? { reason: o.reason } : {}),
      });
      if (o.reap !== false) this.noteGroup(e, o.reason ?? "ended");
      this.settle();
      return true;
    });
  }

  reap(e: GroupOwner, reason: LeftoverReason): boolean {
    return this.locked(() => {
      this.noteGroup(e, reason);
      this.sweep(this.settings(), this.now());
      return this.readLeftovers().some((l) => l.id === e.id);
    });
  }

  stopLeftovers(id?: string): boolean {
    return this.locked(() => {
      this.sweep(this.settings(), this.now());
      return id !== undefined && this.readLeftovers().some((l) => l.id === id);
    });
  }

  stoppedLeftovers(sinceMs: number): GateEventRow[] {
    return this.events().filter(
      (r) => r.event === "stopped-leftovers" && Date.parse(r.at) >= sinceMs,
    );
  }

  noteStopped(o: {
    id: string;
    kind: GateKind;
    who: string;
    label: string;
    cmd: string;
    count: number;
    reason: LeftoverReason;
    signal?: "TERM" | "KILL";
  }): void {
    const { id, kind, who, label, cmd, count, reason, signal } = o;
    this.record({ id, kind, who, label } as GateEntry, {
      event: "stopped-leftovers",
      count,
      cmd,
      reason,
      signal: signal ?? "TERM",
    });
  }

  setStartHold(id: string, hold?: { load: number; limit: number }): void {
    this.locked(() => {
      const e = this.readAll().find((x) => x.id === id);
      if (!e) return;
      if (!hold) {
        if (!e.startHold) return;
        delete e.startHold;
        this.write(e);
        return;
      }
      const load = Math.round(hold.load * 10) / 10;
      const first = !e.startHold;
      e.startHold = {
        load,
        limit: hold.limit,
        since: e.startHold?.since ?? new Date(this.now()).toISOString(),
      };
      this.write(e);
      if (first)
        this.record(e, { event: "start-held", load, limit: hold.limit });
    });
  }

  startedBusy(id: string, hold: { load: number; limit: number }): void {
    this.locked(() => {
      const e = this.readAll().find((x) => x.id === id);
      if (!e) return;
      delete e.startHold;
      this.write(e);
      this.record(e, {
        event: "started-busy",
        load: Math.round(hold.load * 10) / 10,
        limit: hold.limit,
      });
    });
  }

  private get leftoversFile(): string {
    return path.join(this.dir, "leftovers.json");
  }

  private readLeftovers(): Leftover[] {
    try {
      const v = JSON.parse(fs.readFileSync(this.leftoversFile, "utf-8"));
      return Array.isArray(v) ? (v as Leftover[]) : [];
    } catch {
      return [];
    }
  }

  private writeLeftovers(all: Leftover[]): void {
    if (!all.length && !fs.existsSync(this.leftoversFile)) return;
    fs.mkdirSync(this.dir, { recursive: true });
    writeFileAtomic(this.leftoversFile, JSON.stringify(all));
  }

  private noteGroup(e: GroupOwner, reason: LeftoverReason): void {
    if (
      !(e.group !== undefined && e.group > 1) ||
      e.group === process.pid ||
      !e.groupRec
    )
      return;
    const all = this.readLeftovers();
    if (all.some((l) => l.group === e.group)) return;
    all.push({
      group: e.group,
      id: e.id,
      kind: e.kind,
      who: e.who,
      label: e.label,
      cmd: e.cmd ?? "",
      reason,
      endedAt: new Date(this.now()).toISOString(),
      rec: e.groupRec,
      ...(e.boot !== undefined ? { boot: e.boot } : {}),
    });
    this.writeLeftovers(all);
  }

  private sweep(s: GateSettings, now: number): void {
    const all = this.readLeftovers();
    if (!all.length) return;
    const at = new Date(now).toISOString();
    const keep: Leftover[] = [];
    let changed = false;
    const boot = this.groups.boot();
    for (const l of all) {
      const stale =
        !l.rec ||
        l.boot === undefined ||
        Math.abs(l.boot - boot) > BOOT_SLACK_MIN ||
        now - Date.parse(l.endedAt) > LEFTOVER_KEEP_MS;
      const st = stale ? null : this.groups.state(l.rec!);
      if (stale || st?.state === "gone" || st?.state === "reused") {
        changed = true;
        continue;
      }
      if (!st) {
        keep.push(l);
        continue;
      }
      const pids = st.members;
      const row = {
        id: l.id,
        kind: l.kind,
        who: l.who,
        label: l.label,
        cmd: l.cmd,
        count: pids.length,
        reason: l.reason,
      };
      if (!l.termAt) {
        this.groups.signal(l.group, "SIGTERM");
        this.noteStopped({ ...row, signal: "TERM" });
        l.termAt = at;
        changed = true;
      } else if (
        !l.killAt &&
        now - Date.parse(l.termAt) >= s.reapGraceSeconds * 1000
      ) {
        this.groups.signal(l.group, "SIGKILL");
        this.noteStopped({ ...row, signal: "KILL" });
        l.killAt = at;
        changed = true;
      }
      keep.push(l);
    }
    if (changed) this.writeLeftovers(keep);
  }

  yieldTo(
    id: string,
    to: string,
    owns: (e: GateEntry) => boolean,
  ): GateEventRow {
    return this.locked(() => {
      const all = this.settle();
      const e = all.find((x) => x.id === id);
      if (!e || !owns(e))
        throw new GateYieldRefused(`${id} isn't yours (or is gone)`);
      if (e.grantedAt)
        throw new GateYieldRefused(
          `${id} holds its slot; only a waiting entry can yield`,
        );
      const w = all.find((x) => x.id === to);
      if (!w || w.grantedAt || w.id === id)
        throw new GateYieldRefused(
          "the one you let ahead must be another waiting entry (gate status lists them)",
        );
      const order = queueOrder(all, this.settings(), this.now());
      if (order.indexOf(w) < order.indexOf(e))
        throw new GateYieldRefused(`${to} is already ahead of ${id}`);
      const at = new Date(this.now()).toISOString();
      e.yields = [...(e.yields ?? []), { to, at }];
      this.write(e);
      const row = { event: "yielded" as const, to };
      this.record(e, row);
      this.settle();
      return { at, id, kind: e.kind, who: e.who, label: e.label, ...row };
    });
  }

  endEarly(id: string, by: string): GateEventRow | null {
    return this.locked(() => {
      const e = this.readAll().find((x) => x.id === id);
      if (!e) return null;
      this.remove(id);
      const row = {
        event: "ended-early" as const,
        id,
        kind: e.kind,
        who: e.who,
        label: e.label,
        by: by.slice(0, 200),
      };
      const at = this.record(e, row);
      this.settle();
      return { at, ...row };
    });
  }


  private settingsFile(): Record<string, unknown> {
    try {
      const v = JSON.parse(
        fs.readFileSync(path.join(this.dir, "settings.json"), "utf-8"),
      ) as unknown;
      return v && typeof v === "object" && !Array.isArray(v)
        ? (v as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }

  savedValue(key: string): unknown {
    return this.settingsFile()[key];
  }

  boxes(): GateBox[] {
    return boxesOf(this.settingsFile().boxes);
  }

  private writeBoxes(list: GateBox[], fresh: string): void {
    const cur = this.settingsFile();
    if (list.length) cur.boxes = list;
    else delete cur.boxes;
    saveGateSettings(this.dir, cur);
    const st = readBoxStates(this.dir);
    if (fresh in st) {
      delete st[fresh];
      writeBoxStates(this.dir, st);
    }
  }

  setBox(v: unknown): GateBox {
    const c = checkBox(v);
    if (!c.ok) throw new Error(c.error);
    this.locked(() =>
      this.writeBoxes(
        [...this.boxes().filter((b) => b.name !== c.box.name), c.box],
        c.box.name,
      ),
    );
    return c.box;
  }

  removeBox(name: string): boolean {
    return this.locked(() => {
      const list = this.boxes();
      if (!list.some((b) => b.name === name)) return false;
      this.writeBoxes(
        list.filter((b) => b.name !== name),
        name,
      );
      return true;
    });
  }

  setBoxEnabled(name: string, on: boolean): GateBox | null {
    return this.locked(() => {
      const list = this.boxes();
      const b = list.find((x) => x.name === name);
      if (!b) return null;
      if (on) delete b.enabled;
      else b.enabled = false;
      this.writeBoxes(list, name);
      return b;
    });
  }

  boxesOff(): Record<string, BoxOff> {
    const now = this.now();
    const out: Record<string, BoxOff> = {};
    for (const b of this.boxes()) {
      const off = boxOff(b, now);
      if (off) out[b.name] = off;
    }
    return out;
  }


  runnerEntries(): RunnerEntry[] {
    return runnerEntriesOf(this.settingsFile().runner_entries);
  }

  private writeRunnerEntries(list: RunnerEntry[]): void {
    const cur = this.settingsFile();
    if (list.length) cur.runner_entries = list;
    else delete cur.runner_entries;
    saveGateSettings(this.dir, cur);
  }

  setRunnerEntry(v: unknown): RunnerEntry {
    const c = checkRunnerEntry(v);
    if (!c.ok) throw new Error(c.error);
    const e = c.entry;
    return this.locked(() => {
      if (!this.boxes().some((b) => b.name === e.box))
        throw new Error(`no test box ${e.box}: set the box first`);
      const k = entryKey(e);
      const list = this.runnerEntries();
      const at = list.findIndex((x) => entryKey(x) === k);
      if (at >= 0) list[at] = e;
      else list.push(e);
      this.writeRunnerEntries(list);
      return e;
    });
  }

  removeRunnerEntry(repo: string, box: string): boolean {
    return this.locked(() => {
      const k = entryKey({ repo, box });
      const list = this.runnerEntries();
      const left = list.filter((x) => entryKey(x) !== k);
      if (left.length === list.length) return false;
      this.writeRunnerEntries(left);
      return true;
    });
  }

  boxStates(): Record<string, BoxState> {
    return readBoxStates(this.dir);
  }

  private boxCaps(now: number) {
    const boxes = this.boxes();
    const states = boxes.length ? readBoxStates(this.dir) : {};
    const s = this.settings();
    const caps: BoxCap[] = boxes
      .filter((b) => !boxOff(b, now))
      .map((b) =>
        boxCapOf(b, freshYes(states[b.name], now, s.boxCheckTimeoutSeconds)),
      );
    return { boxes, states, caps, used: false };
  }

  private onBox(
    e: GateEntry,
    box: string,
    c: { boxes: GateBox[]; states: Record<string, BoxState>; used: boolean },
  ): void {
    e.box = box;
    const scale = c.boxes.find((b) => b.name === box)?.time_scale;
    if (scale && scale !== 1) e.boxTimeScale = scale;
    delete c.states[box];
    c.used = true;
  }

  async checkBoxes(): Promise<void> {
    const boxes = this.boxes();
    if (!boxes.length) return;
    const s = this.settings();
    for (let round = 0; round < boxes.length; round++) {
      const now = this.now();
      const states = readBoxStates(this.dir);
      const caps = boxes
        .filter(
          (b) =>
            !boxOff(b, now) &&
            !freshNo(states[b.name], now, boxRecheckSeconds(b, s)),
        )
        .map((b) => boxCapOf(b, true));
      const want = boxesWanted(this.readAll(), s, now, caps).filter(
        (n) => !freshYes(states[n], now, s.boxCheckTimeoutSeconds),
      );
      if (!want.length) {
        await gateLocked(() => this.locked(() => this.settle()));
        return;
      }
      const found = await Promise.all(
        want.map(async (n) => {
          const b = boxes.find((x) => x.name === n)!;
          try {
            return {
              n,
              r: withMemory(
                b,
                await this.probe(b, s.boxCheckTimeoutSeconds * 1000),
              ),
            };
          } catch (e) {
            return {
              n,
              r: {
                state: "unreachable" as const,
                reason: (e as Error).message,
              },
            };
          }
        }),
      );
      const no = await gateLocked(() =>
        this.locked(() => {
          const st = readBoxStates(this.dir);
          const at = new Date(this.now()).toISOString();
          for (const { n, r } of found)
            st[n] = boxStateOf(r, at);
          writeBoxStates(this.dir, st);
          this.settle();
          return found.some((f) => f.r.state !== "open");
        }),
      );
      if (!no) return;
    }
  }
}

function whereOf(kind: GateKind, where: string | undefined) {
  return kind === "browser" && where && where !== "local" ? { where } : {};
}
