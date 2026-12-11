import type { Writable } from "stream";
import { spawn } from "child_process";
import * as os from "os";
import * as path from "path";
import { isAgentTokenEnv } from "../../sign-in/actor-token.js";
import {
  personServerFor,
  throughServer,
  type PersonServer,
} from "../../sign-in/person-server-cli.js";
import { classOf, windowHeld } from "../classes.js";
import {
  gateWorkers,
  type LoadHold,
  MEMORY_NOT_MEASURED_WORDS,
  type MemoryHold,
  type SwapHold,
  expectedStart,
  GATE_DEFAULTS,
  loadHold,
  startHold,
  memoryHold,
  swapHold,
  passesSwapHold,
  queueEnd,
  queueMinOf,
  overrun,
  priorityIds,
  yieldedTo,
  type GateEntry,
  type GateKind,
  type GateSettings,
} from "../rules.js";
import {
  GatePriorityRefused,
  GateStore,
  GateYieldRefused,
  checkGatePatch,
  realCores,
  type GateSettingsPatch,
} from "../store.js";
import {
  GATE_CHECKOUT_ENV,
  GATE_STORE_ENV,
  checkoutOf,
  checkoutTag,
  cleanRun,
  realDocker,
  storeTag,
  type Docker,
} from "../ephemeral.js";
import * as fs from "fs";
import {
  boxCouldServe,
  boxEnv,
  checkBox,
  defaultPlace,
  hostOnlyMatch,
} from "../boxes.js";
import {
  SELF,
  browserSlotCheckOn,
  browserSlotRefusal,
  endpointFromEnv,
  personLanguage,
  type UiLanguage,
} from "../browser-container.js";
import {
  GATE_MEANINGS,
  KEPT_PLACE_WORDS,
  PRIORITY_OFF_RUN,
  PRIORITY_OFF_STATUS,
  PRIORITY_OFF_WARNING,
  LEFTOVER_WORDS,
  START_HOLD_WORDS,
} from "../meanings.js";
import { descendsFrom } from "../../sign-in/peer-process.js";
import {
  allowOf,
  checkBaseUrl,
  isLoopbackHost,
} from "../pw-guard.js";
import {
  boxOffWords,
  gateBoxesView,
  gateView,
  type GateMachineView,
  removedView,
} from "../view.js";
import {
  checkRunnerEntry,
  type RunnerEntry,
} from "../runner-entries.js";
import { localDateTime } from "../../shared/local-time.js";
import { product } from "../../shared/product.js";
import { emptyTestList } from "./gate-test-list.js";
import {
  readBoxBrowsers,
  realBrowserRead,
  visualFit,
  visualFilesInRun,
  visualRecords,
  type BrowserRead,
} from "../visual.js";
import { AGENT_ACTOR_ENV } from "../../sessions/env.js";

export const GATE_HELP = {
  usage: "gate <run|status|end|yield|box|runner|settings> ...",
  lines: [
    "Heavy test runs on this machine, taken in turn: one browser suite at a",
    "time; unit suites share (2 at a time by default, 2 of them beside a browser",
    "suite). Browser and unit runs wait in separate lines. Every repo and install",
    "on the machine shares the same queue. A run is never stopped by another.",
    "",
    "{cli} gate run [--kind browser|cpu] [--estimate 6m] [--label <l>] -- <cmd>",
    "    waits for a slot, runs <cmd>, gives the slot back when it ends",
    "    --priority release --reason <why>: a release run a person waits on",
    "    goes to the front of its kind's queue (one at a time; recorded)",
    "    a browser run takes whichever browser slot frees first, here or on a",
    "    test box (DEN_PW_WS is set); --box local keeps it here, --box <name>",
    "    sends it to one box. One with no --base-url, its own browser, no box",
    "    for its Playwright version, or marked host-only stays here, saying why",
    "    --browser-endpoint ws://…: the container browser a browser run uses",
    "    (or DEN_PW_WS, HUB_PW_WEBKIT_WS, E2E_WEBKIT_WS); =self: the run starts",
    "    its own. On macOS a browser run needs one (a Setting)",
    "    a jest, vitest or playwright test run that names no test files and",
    "    no filter is refused (it would run every test); --all-tests allows it.",
    "    npm/pnpm/yarn test is judged by its package.json script; a command",
    "    inside sh -c is not read",
    "{cli} gate status [--json]      who holds a slot, who waits",
    "{cli} gate box <list|add|remove|enable|disable> <name> [--ssh login@host] [--ssh-port N]",
    "    [--ssh-identity <key file>] [--playwright ws://…] [--slots N]",
    "    [--hold-file <path>] [--time-scale X] [--min-free-mem-mb N]",
    "    [--playwright-version X.Y.Z]   test boxes (a person's)",
    "    [--pw <version>=ws://…] (repeat it): a box with a Playwright address",
    "    per version; a run gets the one for its version (--pw-version, else",
    "    the installed Playwright, looking up to the repo's top folder)",
    "    [--window HH:MM-HH:MM] when it may be used, this machine's time",
    "    [--off] added turned off; [--recheck-seconds N] least time between",
    "    checks of a box that says no. Off or outside its window: no slot, no contact",
    "    a box run: --base-url http://<name>.localhost:<port>, or http://127.0.0.1:* for the ports the run opens (never 80/443);",
    "    127.0.0.1, localhost and <name>.localhost are one host there",
    "{cli} gate runner <list|add|remove> <owner/repo> --box <name>",
    "    [--labels a,b] [--routing-variable NAME] [--slots N] [--light]",
    "    [--owner <who>]   CI runner entries: a repo's jobs on a test box",
    "{cli} gate end <id>             end a slot early (a person's only)",
    "{cli} gate yield <my-id> --to <id>",
    "    your waiting run lets another waiting run go just ahead of it",
    "{cli} gate settings [--cpu-slots N] [--cpu-slots-beside-browser N] [--local-browser-slots N] [--cpu-hold-load N] [--max-start-load N] [--max-start-wait-minutes N] [--reap-grace-seconds N]",
    "    [--overrun-margin-minutes N] [--overrun-bell-multiple X]",
    "    [--remote-renew-seconds N] [--remote-lapse-seconds N]",
    "    [--remote-max-slots N] [--remote-max-asks N]",
    "    [--priority-max N] [--priority-pass-limit-minutes N] [--priority-agents 0|1]",
    "    [--release-pass-other-kind-minutes N]",
    "    [--priority-runners 0|1]   (--priority-max 0 needs --yes: it turns release priority off)",
    "    [--claim-minutes N] [--mcp-renew-minutes N] [--mcp-lapse-minutes N] [--mcp-grace-minutes N]",
    "    [--box-check-timeout-seconds N] [--box-recheck-seconds N]",
    '    [--class-order "release, lane, other"] [--class-map "<project>=<class>, label:<pattern>=<class>, *=<class>"]',
    '    [--class-windows "<class>=22:00-06:00/30"]   priority classes per project ("" clears)',
    "    [--browser-requires-container 0|1]   a browser run declares a container browser",
    "    [--browser-box-default any|local]   where a browser run with no --box goes",
    '    [--browser-host-only "<project>, label:<pattern>"]   browser runs kept here ("" clears)',
    "    [--route-agents 0|1]   agents' heavy runs go through the gate (0: run as written, counted)",
    "    [--throwaway-sweep 0|1]   Den removes throwaway test containers whose run ended (0: never runs docker for them)",
    '    [--route-commands "jest, vitest, tsc, playwright, npm test, npm run test*"]   the programs routed ("" clears)',
    "A CI job in a runner VM takes a slot over HTTP with a gate-only runner",
    "token (an agent asks for one; you allow it): docs/gate-slots.md.",
  ],
};

export interface GateRun {
  pid: number | undefined;
  kill: (s: NodeJS.Signals) => void;
  done: Promise<number>;
  dumping?: () => boolean;
  group?: number;
  start?: () => void;
}

export interface GateDeps {
  store: GateStore;
  cores?: number;
  env: NodeJS.ProcessEnv;
  out: (line: string) => void;
  err: (line: string) => void;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  exec: (
    cmd: string,
    args: string[],
    env?: Record<string, string>,
    opts?: { held?: boolean },
  ) => GateRun;
  every: (ms: number, fn: () => void) => () => void;
  onSignal: (h: (signal: NodeJS.Signals) => void) => () => void;
  exit: (code: number) => void;
  pid: number;
  cwd: string;
  lang?: UiLanguage;
  descends?: (pid: number, root: number) => boolean;
  watch?: { folderGone: () => boolean; parentGone: () => boolean };
  server?: PersonServer;
  docker?: Docker;
  browserRead?: BrowserRead;
}

async function viaServer(
  d: GateDeps,
  where: string,
  p: string,
  body: unknown,
): Promise<boolean | null> {
  try {
    const r = await throughServer(
      d.server ?? personServerFor(),
      "POST",
      p,
      body,
    );
    return r === null ? null : true;
  } catch (e) {
    d.err(`${where}: ${(e as Error).message}; nothing was changed`);
    return false;
  }
}

const NESTED_LOOK_MS = 5_000;

const WATCH_LOOK_MS = 1_000;

const HOLD_LOOK_MS = 2_000;

const DEFAULT_BASE = "http://127.0.0.1:*";

function loopbackEndpoint(raw: string): boolean {
  try {
    return isLoopbackHost(new URL(raw).hostname);
  } catch {
    return false;
  }
}

const DUMP_LOOK_MS = 100;

export function coreDumping(pid: number, read = fs.readFileSync): boolean {
  try {
    return /^CoreDumping:\s*1\s*$/m.test(
      String(read(`/proc/${pid}/status`, "utf8")),
    );
  } catch {
    return false;
  }
}

export const GATE_SLOT_ENV = "DEN_GATE_SLOT";
export const GATE_SLOT_KIND_ENV = "DEN_GATE_SLOT_KIND";
export const GATE_SLOT_BOX_ENV = "DEN_GATE_SLOT_BOX";

function heldSlotFor(
  d: GateDeps,
  kind: GateKind,
  where: string | undefined,
): GateEntry | undefined {
  const id = d.env[GATE_SLOT_ENV]?.trim();
  if (!id) return undefined;
  const e = d.store.get(id);
  if (!e?.grantedAt || e.kind !== kind) return undefined;
  const place = e.box ?? "local";
  const want = where ?? "local";
  if (want !== "any" && want !== place) return undefined;
  const under = d.descends ?? ((p, r) => descendsFrom(p, r));
  const roots = [e.runPid, e.pid].filter((p): p is number => !!p && p > 1);
  return roots.some((r) => under(d.pid, r)) ? e : undefined;
}

function isThisMachine(name: string): boolean {
  const full = os.hostname().toLowerCase();
  const n = name.toLowerCase();
  return n === full || n === full.split(".")[0];
}

function machineWords(e: GateEntry): string {
  if (e.box) return ` on box ${e.box}`;
  return e.kind === "browser" && (e.where || e.hostWhy)
    ? " on this machine"
    : "";
}

const signalCode = (s: NodeJS.Signals | null) => {
  const n = s ? os.constants.signals[s] : undefined;
  return typeof n === "number" ? 128 + n : 143;
};

export const GATE_RUN_SIGNALS: NodeJS.Signals[] = [
  "SIGINT",
  "SIGTERM",
  "SIGHUP",
  "SIGQUIT",
];

export const GATE_HOLD_SHIM =
  "IFS= read -r go <&3 || exit 125; exec 3<&-; " +
  'command -v "$1" >/dev/null 2>&1 || { echo "gate run: $1: not found" >&2; exit 127; }; ' +
  'exec "$@"';
export const GATE_HOLD_NEVER_STARTED = 125;

const realExec = (
  cmd: string,
  args: string[],
  env?: Record<string, string>,
  opts?: { held?: boolean },
): GateRun => {
  const held = opts?.held === true && process.platform !== "win32";
  const how = {
    detached: true,
    ...(env ? { env: { ...process.env, ...env } } : {}),
  };
  const k = held
    ? spawn("/bin/sh", ["-c", GATE_HOLD_SHIM, "den-gate-hold", cmd, ...args], {
        ...how,
        stdio: ["inherit", "inherit", "inherit", "pipe"],
      })
    : spawn(cmd, args, { ...how, stdio: "inherit" });
  const go = held ? (k.stdio[3] as Writable | null) : null;
  go?.on("error", () => {});
  const running = () => k.exitCode === null && k.signalCode === null;
  const group = process.platform === "win32" ? undefined : k.pid;
  return {
    pid: k.pid,
    ...(group !== undefined ? { group } : {}),
    kill: (s) => {
      if (!running()) return;
      if (group === undefined) return void k.kill(s);
      try {
        process.kill(-group, s);
      } catch {
        k.kill(s);
      }
    },
    ...(go
      ? {
          start: () => {
            if (go.writableEnded) return;
            go.end("go\n");
          },
        }
      : {}),
    ...(process.platform === "linux"
      ? {
          dumping: () => running() && k.pid !== undefined && coreDumping(k.pid),
        }
      : {}),
    done: new Promise<number>((resolve) => {
      k.on("error", () => resolve(127));
      k.on("exit", (code, signal) => resolve(code ?? signalCode(signal)));
    }),
  };
};

const realOnSignal = (h: (s: NodeJS.Signals) => void) => {
  for (const s of GATE_RUN_SIGNALS) process.on(s, h);
  const quiet = () => {};
  process.stdout.on("error", quiet);
  process.stderr.on("error", quiet);
  return () => {
    for (const s of GATE_RUN_SIGNALS) process.off(s, h);
    process.stdout.off("error", quiet);
    process.stderr.off("error", quiet);
  };
};

export function realGateDeps(): GateDeps {
  return {
    store: new GateStore(),
    env: process.env,
    out: (l) => process.stdout.write(l + "\n"),
    err: (l) => process.stderr.write(l + "\n"),
    now: Date.now,
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    exec: realExec,
    docker: realDocker(),
    every: (ms, fn) => {
      const h = setInterval(fn, ms);
      h.unref();
      return () => clearInterval(h);
    },
    onSignal: realOnSignal,
    exit: (code) => process.exit(code),
    pid: process.pid,
    cwd: process.cwd(),
    watch: realWatch(process.cwd(), process.ppid),
  };
}

function realWatch(cwd: string, ppid: number): GateDeps["watch"] {
  return {
    folderGone: () => !fs.existsSync(cwd),
    parentGone: () => ppid > 1 && process.ppid !== ppid,
  };
}

class GateUsage extends Error {}

const PW_PACKAGES = ["playwright-core", "@playwright/test", "playwright"];

const readJson = (file: string): Record<string, unknown> | undefined => {
  try {
    const v = JSON.parse(fs.readFileSync(file, "utf-8")) as unknown;
    return v && typeof v === "object" && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
};

function installedPlaywright(dir: string, stop: string): string | undefined {
  for (let d = dir; ; d = path.dirname(d)) {
    for (const p of PW_PACKAGES) {
      const v = readJson(
        path.join(d, "node_modules", p, "package.json"),
      )?.version;
      if (typeof v === "string") return v;
    }
    if (d === stop || path.dirname(d) === d) return undefined;
  }
}

function declaredPlaywright(dir: string): string | undefined | null {
  const pkg = readJson(path.join(dir, "package.json"));
  if (!pkg) return null;
  for (const k of [
    "dependencies",
    "devDependencies",
    "optionalDependencies",
    "peerDependencies",
  ]) {
    const deps = pkg[k];
    if (!deps || typeof deps !== "object") continue;
    for (const p of PW_PACKAGES) {
      const r = (deps as Record<string, unknown>)[p];
      if (typeof r === "string") return r;
    }
  }
  return null;
}

function repoTop(dir: string): string {
  for (let d = path.resolve(dir); ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, ".git"))) return d;
    if (path.dirname(d) === d) return path.resolve(dir);
  }
}

function mayLookBelow(cwd: string, home: string): boolean {
  const here = path.resolve(cwd);
  if (path.dirname(here) === here) return false;
  const h = path.resolve(home);
  return here !== h && !h.startsWith(here + path.sep);
}

export const PW_DOWN_DEPTH = 4;
export const PW_DOWN_DIRS = 500;
export function playwrightVersion(
  cwd: string,
  o: { home?: string; list?: (dir: string) => fs.Dirent[] } = {},
): string | undefined {
  const list =
    o.list ?? ((dir: string) => fs.readdirSync(dir, { withFileTypes: true }));
  const top = repoTop(cwd);
  const here = installedPlaywright(cwd, top);
  if (here) return here;
  if (!mayLookBelow(cwd, o.home ?? os.homedir())) return undefined;
  let level = [cwd];
  let listed = 0;
  for (let depth = 0; level.length && depth <= PW_DOWN_DEPTH; depth++) {
    for (const dir of level) {
      const range = declaredPlaywright(dir);
      if (typeof range !== "string") continue;
      const v = installedPlaywright(dir, cwd);
      if (v) return v;
    }
    if (depth === PW_DOWN_DEPTH) break;
    const next: string[] = [];
    for (const dir of level) {
      if (listed++ >= PW_DOWN_DIRS) return undefined;
      let names: fs.Dirent[] = [];
      try {
        names = list(dir);
      } catch {
        continue;
      }
      for (const n of names)
        if (
          n.isDirectory() &&
          n.name !== "node_modules" &&
          !n.name.startsWith(".")
        )
          next.push(path.join(dir, n.name));
    }
    level = next.sort();
  }
  return undefined;
}

export function parseEstimate(v: string): number {
  const m = /^(\d+(?:\.\d+)?)(s|m|h)?$/.exec(v.trim());
  if (!m) throw new GateUsage(`--estimate is a time like 6m, 90s or 1h`);
  const n = Number(m[1]);
  const min = m[2] === "s" ? n / 60 : m[2] === "h" ? n * 60 : n;
  if (!(min > 0)) throw new GateUsage(`--estimate must be above 0`);
  return min;
}

export const isAgentEnv = (env: NodeJS.ProcessEnv): boolean =>
  isAgentTokenEnv(env) || !!env[AGENT_ACTOR_ENV]?.trim();

export function whoAsks(env: NodeJS.ProcessEnv, cwd: string): string {
  const agent = env[AGENT_ACTOR_ENV]?.trim();
  const by = agent ? agent : isAgentTokenEnv(env) ? "an agent" : "a person";
  let title = "Den";
  try {
    title = product().title;
  } catch {
    /* empty */
  }
  return `${title} · ${path.basename(cwd)} · ${by}`;
}

const hm = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

function priorityWords(
  e: GateEntry,
  all: GateEntry[],
  s: Partial<GateSettings>,
): string {
  if (!e.priority) return "";
  const why = `release priority: "${e.priority.reason}"`;
  if (e.grantedAt || priorityIds(all, s).has(e.id)) return `  ${why}`;
  return `  ${why} (waits behind the one ahead)`;
}

export const GATE_WORKERS_ENV = "DEN_GATE_WORKERS";

export function holdWords(h: LoadHold): string {
  return h.why === "release"
    ? `waiting: load ${Math.round(h.load)} ≥ ${h.limit} while a release run holds the browser slot`
    : `waiting: this machine's load is ${h.load.toFixed(1)}, over ${h.perCore} × ${h.cores} cores (${h.limit}), while another unit test run is going; it starts once the load drops or that run ends`;
}

export function swapHoldWords(h: SwapHold): string {
  if (h.unavailable) return memoryUnavailableHoldWords();
  const why =
    h.cause === "growing"
      ? ` and it grew ${h.grewGb} GB in ${h.windowSeconds} s`
      : h.cause === "memory-low"
        ? " and free memory is under the minimum"
        : "";
  return `waiting: this machine has ${h.usedGb} GB of swap in use, over ${h.limitGb} GB,${why} while another run here is going; it starts once that eases or that run ends (test boxes still take runs)`;
}

export function memoryHoldWords(h: MemoryHold): string {
  if (h.unavailable) return memoryUnavailableHoldWords();
  return `waiting: this machine has ${Math.round(h.free)}% of its memory free, under ${h.limit}%, while another run here is going; it starts once memory frees or that run ends (test boxes still take runs)`;
}

export function memoryUnavailableHoldWords(): string {
  return "waiting: memory reading unavailable (this machine's free memory or swap couldn't be read), while another run here is going; it starts once a reading comes back or that run ends (test boxes still take runs)";
}

const gbWords = (b: number) => `${Math.round(b / 1024 ** 3)} GB`;

export function machineLines(m: GateMachineView | undefined): string[] {
  if (!m) return [];
  const out: string[] = [];
  if (m.notMeasured) out.push(`This machine: ${MEMORY_NOT_MEASURED_WORDS}.`);
  else if (m.unavailable)
    out.push(
      "This machine: memory reading unavailable; new runs here wait while another run here is going.",
    );
  if (m.freeMemory !== undefined)
    out.push(
      `This machine: ${m.freeMemory}% of memory free` +
        (m.swapUsedGb ? `, ${m.swapUsedGb} GB of swap in use.` : "."),
    );
  if (m.vms && m.ramBytes !== undefined && m.promisedBytes !== undefined) {
    const limit = gbWords(Math.round(m.ramBytes * (m.share ?? 1)));
    const of = `${m.share ?? 1} × ${gbWords(m.ramBytes)} RAM`;
    if (m.vms.length || m.notCounted?.length)
      out.push(
        m.over
          ? `⚠ VMs here promise ${gbWords(m.promisedBytes)}, over ${limit} (${of}): the machine can run out of memory`
          : `VMs here promise ${gbWords(m.promisedBytes)} of ${limit} (${of}).`,
      );
    for (const v of m.vms)
      out.push(
        `  ${v.name} (${v.runtime}) ${gbWords(v.memBytes)}, ${v.cpus} cpus`,
      );
    for (const n of m.notCounted ?? [])
      out.push(`  ${n}: not counted (couldn't read it)`);
  }
  return out;
}

export function slotLine(
  e: GateEntry,
  all: GateEntry[],
  now: number,
  margin: { overrunMarginMinutes: number } & Partial<GateSettings> & {
      load?: number;
      lang?: UiLanguage;
      cores?: number;
      freeMemory?: number | null;
      swapUsedGb?: number | null;
      swapGrewGb?: number;
    },
): string {
  const yields = yieldedTo(e, all);
  const hold =
    !e.grantedAt && e.kind === "cpu" && !e.priority
      ? loadHold(all, margin, margin.load, margin.cores)
      : undefined;
  const mem =
    !e.grantedAt && (!e.where || e.where === "local" || e.where === "any")
      ? memoryHold(all, margin, margin.freeMemory)
      : undefined;
  const sw =
    !e.grantedAt && (!e.where || e.where === "local" || e.where === "any")
      ? swapHold(all, margin, margin.swapUsedGb, {
          free: margin.freeMemory,
          grewGb: margin.swapGrewGb,
        })
      : undefined;
  const swap = sw && !passesSwapHold(e, sw) ? sw : undefined;
  const cls = classOf(e, margin.classes);
  const win = windowHeld(all, margin.classes, now).get(e.id);
  const pri =
    priorityWords(e, all, margin) +
    (cls ? `  class ${cls}` : "") +
    (win ? `  waits for its ${win.text} window` : "") +
    (hold ? `  ${holdWords(hold)}` : "") +
    (mem ? `  ${memoryHoldWords(mem)}` : "") +
    (swap ? `  ${swapHoldWords(swap)}` : "") +
    (e.grantedAt && e.startHold
      ? `  ${START_HOLD_WORDS[margin.lang ?? "en"](e.startHold.load, e.startHold.limit)}`
      : "") +
    (yields.length ? `  let ${yields.join(", ")} go ahead` : "") +
    (e.browserEndpoint ? `  browser ${e.browserEndpoint}` : "") +
    (e.hostWhy ? `  stays here: ${e.hostWhy}` : "") +
    (e.padded && e.expectedMin !== undefined
      ? `  estimate ${e.estimateMin} min; this usually takes ${e.expectedMin}`
      : "");
  if (e.grantedAt) {
    const late = overrun(e, margin, now) ? " (past its estimate)" : "";
    const on = machineWords(e);
    return `${e.id}  holds ${e.kind}${on}  ${e.who}  "${e.label}"  until about ${hm(queueEnd(e))}${late}${pri}`;
  }
  const where =
    e.where === "any"
      ? " (this machine or a test box)"
      : e.where
        ? ` (box ${e.where})`
        : "";
  const kept = e.orphanedAt
    ? `  ${KEPT_PLACE_WORDS[margin.lang ?? "en"].kept(hm(Date.parse(e.orphanedAt) + (margin.waiterReturnMinutes ?? GATE_DEFAULTS.waiterReturnMinutes) * 60_000))}`
    : "";
  return `${e.id}  waits for ${e.kind}${where}  ${e.who}  "${e.label}"  starts about ${hm(expectedStart(all, e.id, now, margin))}${pri}${kept}`;
}

export function boxStatusLines(store: GateStore, all: GateEntry[]): string[] {
  const browsers = readBoxBrowsers(store.dir);
  return gateBoxesView(
    store,
    all.map((e) => ({ granted: !!e.grantedAt, box: e.box })),
  ).map((b) => {
    const base = `box ${b.name}: ${b.held} of ${b.slots} browser slots held`;
    const read = browsers[b.name];
    const pw =
      (b.playwrightVersions?.length
        ? `, playwright ${b.playwrightVersions.join(", ")}`
        : "") +
      (read?.chromium
        ? `, chromium ${read.chromium} ${read.platform ?? ""}`.trimEnd()
        : read?.error
          ? ", chromium unread"
          : "");
    const still = b.held ? `; ${b.held} of ${b.slots} browser slots held` : "";
    const off = boxOffWords(b);
    if (off) return `box ${b.name}: skipped, ${off}${still}${pw}`;
    if (
      b.state === "held" ||
      b.state === "unreachable" ||
      b.state === "low" ||
      b.state === "unknown"
    )
      return `box ${b.name}: skipped, ${b.state}${b.reason ? `: ${b.reason}` : ""}${pw}`;
    return (b.state === "unchecked" ? `${base}, not checked yet` : base) + pw;
  });
}

function pwPairs(v: string | true | string[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const p of Array.isArray(v) ? v : [String(v)]) {
    const eq = p.indexOf("=");
    if (eq < 1 || eq === p.length - 1)
      throw new GateUsage(
        `--pw is <version>=<ws address>, like 1.61=ws://box:3931 (got ${p.slice(0, 80)})`,
      );
    map[p.slice(0, eq).trim()] = p.slice(eq + 1).trim();
  }
  return map;
}

function flags(args: string[], known: Record<string, boolean | "many">) {
  const f: Record<string, string | true | string[]> = {};
  const pos: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === "--") {
      pos.push(...args.slice(i + 1));
      return { f, pos, rest: true };
    }
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      const put = (k: string, v: string) => {
        if (known[k] !== "many") return void (f[k] = v);
        const was = f[k];
        f[k] = [...(Array.isArray(was) ? was : []), v];
      };
      if (eq > 2 && known[a.slice(0, eq)]) {
        put(a.slice(0, eq), a.slice(eq + 1));
        continue;
      }
      if (!(a in known)) throw new GateUsage(`unknown option ${a}`);
      if (known[a]) {
        const v = args[++i];
        if (v === undefined) throw new GateUsage(`${a} needs a value`);
        put(a, v);
      } else f[a] = true;
    } else pos.push(a);
  }
  return { f, pos, rest: false };
}

function packageScript(cwd: string, name: string): string | undefined {
  try {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(cwd, "package.json"), "utf-8"),
    ) as { scripts?: Record<string, unknown> };
    const s = pkg.scripts?.[name];
    return typeof s === "string" ? s : undefined;
  } catch {
    return undefined;
  }
}

async function run(args: string[], d: GateDeps): Promise<number> {
  const { f, pos, rest } = flags(args, {
    "--kind": true,
    "--estimate": true,
    "--label": true,
    "--priority": true,
    "--reason": true,
    "--box": true,
    "--base-url": true,
    "--pw-version": true,
    "--browser-endpoint": true,
    "--all-tests": false,
  });
  if (!rest || pos.length === 0)
    throw new GateUsage("gate run needs -- <command> [args]");
  const kind = (f["--kind"] ?? "cpu") as string;
  if (kind !== "browser" && kind !== "cpu")
    throw new GateUsage("--kind is browser or cpu");
  const everything = f["--all-tests"]
    ? null
    : emptyTestList(pos, (name) => packageScript(d.cwd, name));
  if (everything)
    throw new GateUsage(
      `this ${everything} run names no test files and no filter, so it would run every test. ` +
        "Name the files (build the list first and check it isn't empty), or pass --all-tests when a full run is meant",
    );
  let where = typeof f["--box"] === "string" ? f["--box"] : undefined;
  if (
    where !== undefined &&
    isThisMachine(where) &&
    !d.store.boxes().some((b) => b.name === where)
  )
    where = "local";
  if (where !== undefined) {
    if (kind !== "browser")
      throw new GateUsage("--box goes with --kind browser");
    if (
      where !== "any" &&
      where !== "local" &&
      !d.store.boxes().some((b) => b.name === where)
    )
      throw new GateUsage(
        `--box is any, local, or a test box's name (${
          d.store
            .boxes()
            .map((b) => b.name)
            .join(", ") || "none set: gate box add"
        })`,
      );
  }
  const label =
    typeof f["--label"] === "string" ? f["--label"] : path.basename(pos[0]!);
  const anyByDefault =
    where === undefined &&
    kind === "browser" &&
    d.store.settings().browserBoxDefault === "any";
  const hostOnly =
    anyByDefault &&
    !!hostOnlyMatch(
      { label, project: path.basename(d.cwd) },
      d.store.settings().browserHostOnly,
    );
  const inside = heldSlotFor(
    d,
    kind as GateKind,
    where ?? (anyByDefault && !hostOnly ? "any" : undefined),
  );
  if (inside) {
    d.err(
      `gate: inside ${inside.id} (holds ${kind}${inside.box ? ` on box ${inside.box}` : ""}); running ${label} in it`,
    );
    if (typeof f["--browser-endpoint"] === "string")
      d.err(
        `gate: --browser-endpoint is not used inside ${inside.id}: the held slot's browser is`,
      );
    const child = d.exec(pos[0]!, pos.slice(1));
    const off = d.onSignal((sig) => child.kill(sig));
    let gone = false;
    let ended = false;
    void child.done.then(() => (ended = true));
    const look = d.every(NESTED_LOOK_MS, () => {
      if (gone) {
        if (!ended) child.kill("SIGKILL");
        return;
      }
      if (d.store.get(inside.id)?.grantedAt) return;
      gone = true;
      d.err(
        `gate: ${inside.id}'s run ended and gave its slot back; stopping ${label}`,
      );
      child.kill("SIGTERM");
    });
    try {
      return await child.done;
    } finally {
      look();
      off();
    }
  }
  const flagEndpoint =
    typeof f["--browser-endpoint"] === "string"
      ? f["--browser-endpoint"].trim()
      : undefined;
  const fromEnv =
    flagEndpoint === undefined && kind === "browser"
      ? endpointFromEnv(d.env)
      : undefined;
  const endpoint = flagEndpoint ?? fromEnv?.endpoint;
  const urls = (typeof f["--base-url"] === "string" ? f["--base-url"] : "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  const envLoopback =
    flagEndpoint === undefined &&
    fromEnv !== undefined &&
    loopbackEndpoint(fromEnv.endpoint);
  const pwFlag =
    typeof f["--pw-version"] === "string" ? f["--pw-version"] : undefined;
  let hostWhy: string | undefined;
  let onlyBoxes: string[] | undefined;
  if (anyByDefault && d.store.boxes().length) {
    const badUrl = urls.map(checkBaseUrl).find(Boolean);
    const pick = badUrl
      ? { why: `--base-url ${badUrl}, so a test box can't reach the app` }
      : defaultPlace({
          setting: "any",
          hostOnly: d.store.settings().browserHostOnly,
          label,
          project: path.basename(d.cwd),
          boxes: d.store.boxes(),
          baseUrl: true,
          pwVersion: pwFlag ?? playwrightVersion(d.cwd),
          ...(endpoint !== undefined && !envLoopback
            ? {
                ownBrowser:
                  endpoint === SELF
                    ? "it starts its own browser container"
                    : `it brings its own browser (${fromEnv?.from ?? "--browser-endpoint"})`,
              }
            : {}),
        });
    where = pick.where;
    hostWhy = pick.why;
    onlyBoxes = pick.only;
    if (where === "any" && !urls.length) urls.push(DEFAULT_BASE);
    if (hostWhy) d.err(`gate: stays on this machine: ${hostWhy}`);
    if (pick.skipped) d.err(`gate: skips ${pick.skipped}`);
  }
  if (kind === "browser" && where && where !== "local") {
    const visual = visualFilesInRun(
      d.cwd,
      pos,
      !!f["--all-tests"],
      repoTop(d.cwd),
    );
    if (visual.length) {
      const named = where !== "any";
      const fit = await visualFit({
        boxes: d.store
          .boxes()
          .filter((b) =>
            named ? b.name === where : !onlyBoxes || onlyBoxes.includes(b.name),
          ),
        records: visualRecords(visual, d.cwd, repoTop(d.cwd)),
        pwVersion: pwFlag ?? playwrightVersion(d.cwd),
        read: d.browserRead ?? realBrowserRead,
        timeoutMs: d.store.settings().boxCheckTimeoutSeconds * 1000,
        dir: d.store.dir,
        now: d.now,
      });
      const what =
        visual.length === 1
          ? visual[0]!
          : `${visual.length} visual-reference tests (${visual[0]}, …)`;
      if (named && !fit.fit.length)
        throw new GateUsage(
          `${fit.unfit[0]?.why ?? `box ${where} can't be read`}. ${what} runs only on a box with the browser its references were taken on: --box any, or CI`,
        );
      if (!named) {
        for (const u of fit.unfit) d.err(`gate: skips ${u.why}`);
        if (!fit.fit.length) {
          const none =
            "no test box serves the browser the visual references were taken on";
          if (f["--box"] === "any")
            throw new GateUsage(
              `${none}. ${what} runs on such a box, or in CI`,
            );
          d.err(`gate: stays on this machine: ${none}`);
          where = undefined;
          onlyBoxes = undefined;
        } else onlyBoxes = fit.fit;
      }
    }
  }
  const verdict = await browserSlotCheckOn(d.store, {
    kind: kind as GateKind,
    ...(endpoint !== undefined ? { endpoint } : {}),
    ...(where ? { where } : {}),
    ...(where === "any"
      ? {
          boxCouldServe: boxCouldServe(
            d.store.boxes(),
            pwFlag ?? playwrightVersion(d.cwd),
            onlyBoxes,
          ),
        }
      : {}),
  });
  if (!verdict.ok)
    throw new GateUsage(
      browserSlotRefusal(verdict, {
        lang: d.lang ?? personLanguage(),
        surface: "cli",
        cli: product().cli,
        ...(fromEnv ? { from: fromEnv.from } : {}),
        ...(endpoint !== undefined ? { value: endpoint } : {}),
      }),
    );
  const allow: string[] = [];
  if (where && where !== "local") {
    if (!urls.length)
      throw new GateUsage(
        "a box run needs --base-url http://<name>.localhost:<port>[,…] (or http://127.0.0.1:* for the ports the run opens itself): the app's loopback addresses, never port 80 or 443",
      );
    for (const u of urls) {
      const bad = checkBaseUrl(u);
      if (bad) throw new GateUsage(`--base-url ${bad}`);
      allow.push(allowOf(u));
    }
  }
  const pwVersion =
    pwFlag !== undefined
      ? pwFlag
      : where && where !== "local"
        ? playwrightVersion(d.cwd)
        : undefined;
  const named =
    where && where !== "any" && where !== "local"
      ? d.store.boxes().find((b) => b.name === where)
      : undefined;
  if (named?.playwright_endpoints && !pwVersion)
    throw new GateUsage(
      `box ${named.name} serves Playwright ${Object.keys(named.playwright_endpoints).join(", ")} and this run's Playwright version is unknown: pass --pw-version`,
    );
  const estimateMin =
    typeof f["--estimate"] === "string"
      ? parseEstimate(f["--estimate"])
      : undefined;
  const priority = f["--priority"];
  const reason = typeof f["--reason"] === "string" ? f["--reason"].trim() : "";
  if (priority !== undefined && priority !== "release")
    throw new GateUsage("--priority is release");
  if (priority && !reason)
    throw new GateUsage(
      '--priority release needs --reason "<why>" (who waits on it)',
    );
  if (reason && !priority)
    throw new GateUsage("--reason goes with --priority release");
  const s = d.store;
  const actor = d.env[AGENT_ACTOR_ENV]?.trim();
  const checkout = checkoutTag(checkoutOf(d.cwd));
  let e: GateEntry | null;
  try {
    e = s.ask({
      kind: kind as GateKind,
      who: whoAsks(d.env, d.cwd),
      label,
      pid: d.pid,
      estimateMin,
      agent: isAgentEnv(d.env),
      project: path.basename(d.cwd),
      checkout,
      ...(actor ? { actor } : {}),
      ...(priority ? { priority: { reason } } : {}),
      ...(where ? { where } : {}),
      ...(pwVersion ? { pwVersion } : {}),
      ...(verdict.declared ? { browserEndpoint: verdict.declared } : {}),
      ...(hostWhy ? { hostWhy } : {}),
      ...(onlyBoxes ? { onlyBoxes } : {}),
      ...(verdict.ok && verdict.boxesOnly ? { boxesOnly: true } : {}),
    });
  } catch (err) {
    if (err instanceof GatePriorityRefused) throw new GateUsage(err.message);
    throw err;
  }
  const kw = KEPT_PLACE_WORDS[d.lang ?? personLanguage()];
  if (s.lastAskReattached)
    d.err(`gate: ${kw.back(e.id, hm(Date.parse(e.askedAt)))}`);
  else {
    const was = s.droppedFor(e);
    if (was)
      d.err(
        `gate: ${kw.letGo(hm(Date.parse(was.askedAt)), hm(Date.parse(was.at)), s.settings().waiterReturnMinutes)}`,
      );
  }
  if (priority && s.settings().priorityMax === 0)
    d.err(`gate: ${PRIORITY_OFF_RUN[d.lang ?? personLanguage()]}`);
  const id = e.id;
  const onBox = !!e.box;
  let child: GateRun | undefined;
  let released = false;
  let dumped = false;
  let cancelled: number | undefined;
  const release = () => {
    if (!released) s.release(id);
    released = true;
  };
  const off = d.onSignal((sig) => {
    if (child) return child.kill(sig);
    const keep =
      (sig === "SIGHUP" || sig === "SIGTERM") &&
      s.settings().waiterReturnMinutes > 0;
    if (keep) released = true;
    else release();
    cancelled = signalCode(sig);
    d.exit(cancelled);
  });
  try {
    let said = 0;
    while (!e.grantedAt) {
      if (d.now() - said >= 60_000) {
        const all = s.list();
        const set = s.settings();
        for (const h of all.filter((x) => x.grantedAt))
          d.err(`waiting: ${slotLine(h, all, d.now(), set)}`);
        const hold =
          e.kind === "cpu" && !e.priority
            ? loadHold(all, set, s.load(), s.cores())
            : undefined;
        if (hold) d.err(holdWords(hold));
        const mem =
          !where || where === "local"
            ? memoryHold(all, set, s.freeMemory())
            : undefined;
        if (mem) d.err(memoryHoldWords(mem));
        const swapGb = s.swapUsedGb();
        const sw =
          !where || where === "local"
            ? swapHold(all, set, swapGb, {
                free: s.freeMemory(),
                grewGb: s.swapGrewGb(swapGb),
              })
            : undefined;
        if (sw && !passesSwapHold(e, sw)) d.err(swapHoldWords(sw));
        said = d.now();
      }
      await d.sleep(2_000);
      if (cancelled !== undefined) return cancelled;
      if (where && where !== "local") await s.checkBoxes();
      e = s.get(id);
      if (!e) throw new Error(`the slot ${id} was ended while waiting`);
    }
    const box = e.box ? s.boxes().find((b) => b.name === e!.box) : undefined;
    const held = await waitForLoad(d, id, label);
    if (cancelled !== undefined) return cancelled;
    if (held === "gone")
      throw new Error(`the slot ${id} was ended while waiting`);
    d.err(`gate: ${id} holds ${kind}${machineWords(e)}; running ${label}`);
    const slotEnv: Record<string, string> = {
      [GATE_SLOT_ENV]: id,
      [GATE_SLOT_KIND_ENV]: kind,
      [GATE_SLOT_BOX_ENV]: e.box ?? "local",
      [GATE_STORE_ENV]: storeTag(s.dir),
      [GATE_CHECKOUT_ENV]: checkout,
    };
    if (kind === "cpu" && !e.box)
      slotEnv[GATE_WORKERS_ENV] = String(
        gateWorkers(d.cores ?? realCores(), s.settings().cpuSlots),
      );
    const hold = { held: true };
    child = box
      ? d.exec(
          pos[0]!,
          pos.slice(1),
          {
            ...boxEnv(box, e.pwVersion),
            DEN_GATE_ALLOW: allow.join(","),
            ...slotEnv,
          },
          hold,
        )
      : flagEndpoint && flagEndpoint !== "self" && kind === "browser"
        ?
          d.exec(
            pos[0]!,
            pos.slice(1),
            { DEN_PW_WS: flagEndpoint, ...slotEnv },
            hold,
          )
        : d.exec(pos[0]!, pos.slice(1), slotEnv, hold);
    if (child.pid !== undefined)
      s.setRunPid(id, child.pid, { group: child.group, cmd: pos[0] });
    child.start?.();
    const recorded = s.get(id);
    const mine = {
      id,
      kind: e.kind,
      who: e.who,
      label: e.label,
      ...(recorded?.group !== undefined
        ? {
            group: recorded.group,
            groupRec: recorded.groupRec,
            boot: recorded.boot,
          }
        : {}),
      cmd: path.basename(pos[0]!).slice(0, 60),
    };
    const watch = d.watch;
    const noWatch = watch
      ? d.every(WATCH_LOOK_MS, () => {
          if (released) return;
          const why = watch.folderGone()
            ? "folder-gone"
            : watch.parentGone()
              ? "parent-gone"
              : undefined;
          if (!why) return;
          d.err(
            `gate: ${label}: ${why === "folder-gone" ? "its folder was deleted" : "the process that started it is gone"}; stopping it and what it started`,
          );
          s.release(id, { reason: why });
          released = true;
        })
      : () => {};
    const dumping = child.dumping;
    const noDump = dumping
      ? d.every(DUMP_LOOK_MS, () => {
          if (!released && dumping()) {
            s.release(id, { reap: false });
            released = true;
            dumped = true;
          }
        })
      : () => {};
    let flagged = false;
    const stop = d.every(60_000, () => {
      const now = s.get(id);
      if (!now || flagged || !now.flaggedAt) return;
      flagged = true;
      d.err(
        `gate: ${label} is past its estimate (${queueMinOf(now)} min${now.padded ? `, measured; ${now.estimateMin} min was given` : ""}); it is not stopped, and the slot stays its own until it ends`,
      );
    });
    let code: number;
    try {
      code = await child.done;
    } finally {
      noDump();
      noWatch();
      stop();
    }
    release();
    if (dumped) s.reap(mine, "ended");
    if (mine.group !== undefined) {
      const until = d.now() + (s.settings().reapGraceSeconds + 2) * 1000;
      while (s.stopLeftovers(id) && d.now() < until) await d.sleep(200);
    }
    return code;
  } finally {
    off();
    release();
    if (d.docker && !onBox) await cleanRun(s, id, d.docker, checkout);
  }
}

async function waitForLoad(
  d: GateDeps,
  id: string,
  label: string,
): Promise<"start" | "busy" | "gone"> {
  const s = d.store;
  const t0 = d.now();
  let said = -Infinity;
  for (;;) {
    const set = s.settings();
    const hold = startHold(set, s.load());
    if (!hold) {
      s.setStartHold(id);
      return "start";
    }
    const waitMs = set.maxStartWaitMinutes * 60_000;
    if (set.maxStartWaitMinutes > 0 && d.now() - t0 >= waitMs) {
      s.startedBusy(id, hold);
      d.err(
        `gate: ${label}: the load (${round1(hold.load)}) is still at or over ${hold.limit} after ${set.maxStartWaitMinutes} min; starting anyway (recorded as busy)`,
      );
      return "busy";
    }
    s.setStartHold(id, hold);
    if (d.now() - said >= 60_000) {
      d.err(
        `gate: ${id} holds its slot; ${START_HOLD_WORDS[d.lang ?? personLanguage()](round1(hold.load), hold.limit)} (gates.max_start_load)`,
      );
      said = d.now();
    }
    await d.sleep(HOLD_LOOK_MS);
    if (!s.get(id)) return "gone";
  }
}

const round1 = (n: number) => Math.round(n * 10) / 10;

function status(args: string[], d: GateDeps): number {
  const { f } = flags(args, { "--json": false });
  if (f["--json"]) {
    d.out(JSON.stringify(gateView(d.store, d.now()), null, 2));
    return 0;
  }
  const all = d.store.list();
  const set = {
    ...d.store.settings(),
    load: d.store.load(),
    cores: d.store.cores(),
    freeMemory: d.store.freeMemory(),
    swapUsedGb: d.store.swapUsedGb(),
    swapGrewGb: d.store.swapGrewGb(d.store.swapUsedGb()),
    lang: d.lang ?? personLanguage(),
  };
  if (all.length === 0) d.out("No gate runs hold or wait.");
  for (const e of all) d.out(slotLine(e, all, d.now(), set));
  for (const l of boxStatusLines(d.store, all)) d.out(l);
  for (const l of machineLines(
    gateView(d.store, d.now(), { vmsNow: true }).machine,
  ))
    d.out(l);
  for (const r of removedView(d.store, d.now()))
    d.out(
      `Gate: removed ${r.count} container${r.count === 1 ? "" : "s"} for ${r.label} (${r.id}) at ${localDateTime(r.at)}${r.images.length ? `: ${r.images.join(", ")}` : ""}`,
    );
  for (const r of d.store.stoppedLeftovers(d.now() - 60 * 60_000))
    if (r.signal !== "KILL")
      d.out(
        `${hm(Date.parse(r.at))}  ${LEFTOVER_WORDS[set.lang](r.count ?? 0, r.label, r.cmd ?? "")}${r.reason && r.reason !== "ended" ? `  (${r.reason})` : ""}`,
      );
  if (set.priorityMax === 0)
    d.out(PRIORITY_OFF_STATUS[d.lang ?? personLanguage()]);
  return 0;
}

async function boxCmd(args: string[], d: GateDeps): Promise<number> {
  const [verb, ...rest] = args;
  if (verb === "list" || verb === undefined) {
    const boxes = d.store.boxes();
    if (!boxes.length) d.out("No test boxes set (gate box add).");
    for (const b of boxes)
      d.out(
        `${b.name}  ${b.browser_slots} browser slot${b.browser_slots === 1 ? "" : "s"}` +
          (b.ssh ? `  ssh ${b.ssh}${b.ssh_port ? `:${b.ssh_port}` : ""}` : "") +
          (b.playwright ? `  playwright ${b.playwright}` : "") +
          (b.playwright_endpoints
            ? `  playwright ${Object.entries(b.playwright_endpoints)
                .map(([v, ws]) => `${v}=${ws}`)
                .join(", ")}`
            : "") +
          (b.hold_file ? `  hold file ${b.hold_file}` : "") +
          (b.time_scale && b.time_scale !== 1
            ? `  time scale ${b.time_scale}`
            : "") +
          (b.window ? `  window ${b.window} (this machine's time)` : "") +
          (b.recheck_seconds
            ? `  rechecked after ${b.recheck_seconds} s`
            : "") +
          (b.enabled === false ? "  turned off" : ""),
      );
    return 0;
  }
  if (
    verb !== "add" &&
    verb !== "remove" &&
    verb !== "enable" &&
    verb !== "disable"
  )
    throw new GateUsage("gate box <list|add|remove|enable|disable> ...");
  if (isAgentEnv(d.env))
    throw new GateUsage(
      `gate box ${verb}: only a person can change the test boxes (this is an agent)`,
    );
  const { f, pos } = flags(rest, {
    "--ssh": true,
    "--ssh-port": true,
    "--ssh-identity": true,
    "--playwright": true,
    "--slots": true,
    "--hold-file": true,
    "--time-scale": true,
    "--min-free-mem-mb": true,
    "--playwright-version": true,
    "--pw": "many",
    "--window": true,
    "--recheck-seconds": true,
    "--off": false,
  });
  const [name, extra] = pos;
  if (!name || extra) throw new GateUsage(`gate box ${verb} needs one <name>`);
  if (verb === "enable" || verb === "disable") {
    const via = await viaServer(
      d,
      `gate box ${verb}`,
      "/api/gate-slots/boxes/enable",
      {
        name,
        enabled: verb === "enable",
      },
    );
    if (via === false) return 1;
    if (via) {
      d.out(
        verb === "enable"
          ? `Box ${name} turned on.`
          : `Box ${name} turned off: no new slots and no contact. Its running slots finish.`,
      );
      return 0;
    }
    const b = d.store.setBoxEnabled(name, verb === "enable");
    if (!b) {
      d.err(`gate box ${verb}: no box ${name}`);
      return 1;
    }
    d.out(
      verb === "enable"
        ? `Box ${name} turned on${b.window ? `: slots within ${b.window}, this machine's time` : ""}.`
        : `Box ${name} turned off: no new slots and no contact. Its running slots finish.`,
    );
    return 0;
  }
  if (verb === "remove") {
    const via = await viaServer(
      d,
      "gate box remove",
      "/api/gate-slots/boxes/remove",
      {
        name,
      },
    );
    if (via === false) return 1;
    if (!via && !d.store.removeBox(name)) {
      d.err(`gate box remove: no box ${name}`);
      return 1;
    }
    d.out(`Removed box ${name}. Its running slots finish.`);
    return 0;
  }
  const num = (k: string) =>
    typeof f[k] === "string" ? Number(f[k]) : undefined;
  const c = checkBox({
    name,
    ssh: f["--ssh"],
    ssh_port: num("--ssh-port"),
    ssh_identity: f["--ssh-identity"],
    playwright: f["--playwright"],
    browser_slots: num("--slots"),
    hold_file: f["--hold-file"],
    time_scale: num("--time-scale"),
    min_free_mem_mb: num("--min-free-mem-mb"),
    playwright_version: f["--playwright-version"],
    ...(f["--pw"] ? { playwright_endpoints: pwPairs(f["--pw"]) } : {}),
    window: f["--window"],
    recheck_seconds: num("--recheck-seconds"),
    ...(f["--off"] ? { enabled: false } : {}),
  });
  if (!c.ok) throw new GateUsage(c.error);
  const via = await viaServer(d, "gate box add", "/api/gate-slots/boxes", {
    box: c.box,
  });
  if (via === false) return 1;
  if (!via) d.store.setBox(c.box);
  d.out(
    `Box ${name} set: ${c.box.browser_slots} browser slot${c.box.browser_slots === 1 ? "" : "s"}. A browser run with --base-url takes it when it is free (gate settings --browser-box-default local: only with --box).`,
  );
  return 0;
}

async function end(args: string[], d: GateDeps): Promise<number> {
  if (isAgentEnv(d.env))
    throw new GateUsage(
      "gate end: only a person can end a slot early (this is an agent)",
    );
  const [id, extra] = flags(args, {}).pos;
  if (!id || extra) throw new GateUsage("gate end needs one <id>");
  if (/^[a-z0-9-]{1,64}$/.test(id)) {
    const via = await viaServer(d, "gate end", "/api/gate-slots/end", { id });
    if (via === false) return 1;
    if (via) {
      d.out(`Ended ${id}. Whoever ran it was not stopped; its slot is free.`);
      return 0;
    }
  }
  if (
    !/^[a-z0-9-]{1,64}$/.test(id) ||
    !d.store.endEarly(id, whoAsks(d.env, d.cwd))
  ) {
    d.err(`gate end: no slot ${id}`);
    return 1;
  }
  d.out(`Ended ${id}. Whoever ran it was not stopped; its slot is free.`);
  return 0;
}

function yieldPlace(args: string[], d: GateDeps): number {
  const { f, pos } = flags(args, { "--to": true });
  const [id, extra] = pos;
  const to = f["--to"];
  if (!id || extra || typeof to !== "string")
    throw new GateUsage("gate yield needs <my-id> --to <their-id>");
  const actor = d.env[AGENT_ACTOR_ENV]?.trim();
  const agent = isAgentEnv(d.env);
  const owns = (e: GateEntry) =>
    !e.remote && (agent ? !!actor && e.actor === actor : !e.agent);
  try {
    d.store.yieldTo(id, to, owns);
  } catch (err) {
    if (err instanceof GateYieldRefused) {
      d.err(`gate yield: ${err.message}`);
      return 1;
    }
    throw err;
  }
  d.out(`${to} goes just ahead of ${id}; ${id} keeps its place otherwise.`);
  return 0;
}

export function runnerEntryLine(e: RunnerEntry): string {
  return (
    `${e.repo} on ${e.box}  ${e.heavy ? "heavy" : "light"}, ${e.slots} at a time` +
    `  labels ${e.labels.join(",")}  routing variable ${e.routing_variable}` +
    `  owner ${e.owner}`
  );
}

function runnerCmd(args: string[], d: GateDeps): number {
  const [verb, ...rest] = args;
  if (verb === "list" || verb === undefined) {
    const list = d.store.runnerEntries();
    if (!list.length) d.out("No runner entries set (gate runner add).");
    for (const e of list) d.out(runnerEntryLine(e));
    return 0;
  }
  if (verb !== "add" && verb !== "remove")
    throw new GateUsage("gate runner <list|add|remove> ...");
  if (isAgentEnv(d.env))
    throw new GateUsage(
      `gate runner ${verb}: only a person changes the runner entries (this is an agent; ask with the held write gate_runner_entry_set)`,
    );
  const { f, pos } = flags(rest, {
    "--box": true,
    "--labels": true,
    "--routing-variable": true,
    "--slots": true,
    "--light": false,
    "--owner": true,
  });
  const [repo, extra] = pos;
  if (!repo || extra)
    throw new GateUsage(`gate runner ${verb} needs one <owner/repo>`);
  const box = typeof f["--box"] === "string" ? f["--box"] : "";
  if (!box) throw new GateUsage(`gate runner ${verb} needs --box <name>`);
  if (verb === "remove") {
    if (!d.store.removeRunnerEntry(repo, box)) {
      d.err(`gate runner remove: no entry for ${repo} on ${box}`);
      return 1;
    }
    d.out(`Removed the runner entry for ${repo} on ${box}.`);
    return 0;
  }
  const c = checkRunnerEntry({
    repo,
    box,
    labels: f["--labels"],
    routing_variable: f["--routing-variable"],
    slots: typeof f["--slots"] === "string" ? Number(f["--slots"]) : undefined,
    heavy: f["--light"] === true ? false : undefined,
    owner: f["--owner"],
  });
  if (!c.ok) throw new GateUsage(c.error);
  try {
    d.store.setRunnerEntry(c.entry);
  } catch (e) {
    throw new GateUsage((e as Error).message);
  }
  d.out(`Runner entry set: ${runnerEntryLine(c.entry)}.`);
  return 0;
}

async function settings(args: string[], d: GateDeps): Promise<number> {
  const { f } = flags(args, {
    "--cpu-slots": true,
    "--overrun-margin-minutes": true,
    "--overrun-bell-multiple": true,
    "--remote-renew-seconds": true,
    "--remote-lapse-seconds": true,
    "--remote-max-slots": true,
    "--remote-max-asks": true,
    "--cpu-slots-beside-browser": true,
    "--cpu-slots-beside-release-browser": true,
    "--local-browser-slots": true,
    "--cpu-hold-load": true,
    "--load-hold-per-core": true,
    "--max-start-load": true,
    "--max-start-wait-minutes": true,
    "--reap-grace-seconds": true,
    "--memory-free-min-percent": true,
    "--swap-hold-gb": true,
    "--swap-grow-gb": true,
    "--swap-grow-window-seconds": true,
    "--vm-memory-share": true,
    "--priority-max": true,
    "--priority-pass-limit-minutes": true,
    "--release-pass-other-kind-minutes": true,
    "--priority-agents": true,
    "--priority-runners": true,
    "--claim-minutes": true,
    "--mcp-renew-minutes": true,
    "--mcp-lapse-minutes": true,
    "--mcp-grace-minutes": true,
    "--waiter-return-minutes": true,
    "--box-check-timeout-seconds": true,
    "--box-recheck-seconds": true,
    "--class-order": true,
    "--class-map": true,
    "--class-windows": true,
    "--browser-requires-container": true,
    "--browser-box-default": true,
    "--browser-host-only": true,
    "--route-agents": true,
    "--throwaway-sweep": true,
    "--route-commands": true,
    "--yes": false,
    "--reason": true,
  });
  const raw: Record<string, number | string | null> = {};
  for (const [flag, key] of [
    ["--cpu-slots", "cpu_slots"],
    ["--cpu-slots-beside-browser", "cpu_slots_beside_browser"],
    ["--cpu-slots-beside-release-browser", "cpu_slots_beside_release_browser"],
    ["--local-browser-slots", "local_browser_slots"],
    ["--cpu-hold-load", "cpu_hold_load"],
    ["--load-hold-per-core", "load_hold_per_core"],
    ["--max-start-load", "max_start_load"],
    ["--max-start-wait-minutes", "max_start_wait_minutes"],
    ["--reap-grace-seconds", "reap_grace_seconds"],
    ["--memory-free-min-percent", "memory_free_min_percent"],
    ["--swap-hold-gb", "swap_hold_gb"],
    ["--swap-grow-gb", "swap_grow_gb"],
    ["--swap-grow-window-seconds", "swap_grow_window_seconds"],
    ["--memory-reading-keep-seconds", "memory_reading_keep_seconds"],
    ["--vm-memory-share", "vm_memory_share"],
    ["--overrun-margin-minutes", "overrun_margin_minutes"],
    ["--overrun-bell-multiple", "overrun_bell_multiple"],
    ["--remote-renew-seconds", "remote_renew_seconds"],
    ["--remote-lapse-seconds", "remote_lapse_seconds"],
    ["--remote-max-slots", "remote_max_slots"],
    ["--remote-max-asks", "remote_max_asks"],
    ["--priority-max", "priority_max"],
    ["--priority-pass-limit-minutes", "priority_pass_limit_minutes"],
    ["--release-pass-other-kind-minutes", "release_pass_other_kind_minutes"],
    ["--priority-agents", "priority_agents"],
    ["--route-agents", "route_agents"],
    ["--throwaway-sweep", "throwaway_sweep"],
    ["--priority-runners", "priority_runners"],
    ["--claim-minutes", "claim_minutes"],
    ["--mcp-renew-minutes", "mcp_renew_minutes"],
    ["--mcp-lapse-minutes", "mcp_lapse_minutes"],
    ["--mcp-grace-minutes", "mcp_grace_minutes"],
    ["--waiter-return-minutes", "waiter_return_minutes"],
    ["--box-check-timeout-seconds", "box_check_timeout_seconds"],
    ["--box-recheck-seconds", "box_recheck_seconds"],
    ["--browser-requires-container", "browser_requires_container"],
  ] as const) {
    const v = f[flag];
    if (typeof v === "string")
      raw[key] = key === "route_agents" ? v : Number(v);
  }
  for (const [flag, key] of [
    ["--class-order", "class_order"],
    ["--class-map", "class_map"],
    ["--class-windows", "class_windows"],
    ["--browser-box-default", "browser_box_default"],
    ["--browser-host-only", "browser_host_only"],
    ["--route-commands", "route_commands"],
  ] as const) {
    const v = f[flag];
    if (typeof v === "string") raw[key] = v.trim() || null;
  }
  if (Object.keys(raw).length) {
    const c = checkGatePatch(raw);
    if (!c.ok) throw new GateUsage(c.error);
    if (isAgentEnv(d.env)) {
      const done = await askGateSettings(d, c.patch, f["--reason"]);
      if (done !== 0) return done;
      return showSettings(d);
    }
    const lang = d.lang ?? personLanguage();
    if (
      (c.patch as GateSettingsPatch).priority_max === 0 &&
      d.store.settings().priorityMax !== 0 &&
      !f["--yes"]
    ) {
      d.err(`gate settings: ${PRIORITY_OFF_WARNING[lang]}`);
      return 1;
    }
    const via = await viaServer(d, "gate settings", "/api/settings", {
      gate_slots: c.patch,
    });
    if (via === false) return 1;
    if (via === null)
      d.store.writeSettings(
        c.patch as GateSettingsPatch,
        whoAsks(d.env, d.cwd),
      );
  }
  return showSettings(d);
}

async function askGateSettings(
  d: GateDeps,
  patch: GateSettingsPatch,
  reasonFlag: string | boolean | string[] | undefined,
): Promise<number> {
  const reason = typeof reasonFlag === "string" ? reasonFlag.trim() : "";
  if (!reason)
    throw new GateUsage(
      'gate settings: an agent asks the person for a change: add --reason "<why>"',
    );
  let r: Awaited<ReturnType<PersonServer>>;
  try {
    r = await (d.server ?? personServerFor())("POST", "/api/approvals", {
      action: "gate_settings_set",
      args: { settings: patch, reason },
    });
  } catch (e) {
    d.err(`gate settings: ${(e as Error).message}; nothing was changed`);
    return 1;
  }
  if (r === null) {
    d.err(
      "gate settings: Den's web app isn't answering, so nothing was asked or changed",
    );
    return 1;
  }
  const j = r.json ?? {};
  const result = (j.result ?? {}) as Record<string, unknown>;
  if ((r.status !== 200 && r.status !== 202) || j.ok === false) {
    d.err(`gate settings: ${String(j.error ?? `Den answered ${r.status}`)}`);
    return 1;
  }
  if (j.state === "done" && result.ok === false) {
    d.err(`gate settings: ${String(result.error ?? "it failed")}`);
    return 1;
  }
  if (j.state === "done") {
    const changed = Array.isArray(result.changed) ? result.changed : [];
    d.out(
      changed.length
        ? `✓ gate settings changed: ${changed.join(", ")}`
        : `✓ gate settings: ${String(result.note ?? "already in effect")}`,
    );
    return 0;
  }
  d.out(
    `gate settings: waiting for the person's Allow in Den (request ${String(j.id ?? "")}); check it with the MCP tool approval_check`,
  );
  return 0;
}

function showSettings(d: GateDeps): number {
  const s = d.store.settings();
  const meanings = GATE_MEANINGS[d.lang ?? personLanguage()];
  for (const [k, m] of Object.entries(meanings)) {
    const camel = k.replace(/_([a-z])/g, (_x, c: string) => c.toUpperCase());
    const v = (s as unknown as Record<string, unknown>)[camel];
    const shown =
      typeof v === "boolean" ? (v ? 1 : 0) : v === undefined ? "" : v;
    d.out(`  ${k}: ${m} · now ${shown === "" ? "unset" : String(shown)}`);
  }
  d.out(
    `cpu slots ${s.cpuSlots}, ${s.cpuSlotsBesideBrowser ? `${s.cpuSlotsBesideBrowser} beside a browser run` : "none beside a browser run"}, ${s.cpuSlotsBesideReleaseBrowser ? `${s.cpuSlotsBesideReleaseBrowser} beside a release one` : "none beside a release one"} · browser runs at once here ${s.localBrowserSlots} · ${s.cpuHoldLoad ? `cpu runs wait at load ${s.cpuHoldLoad} while a release browser run holds` : "no load hold (cpu_hold_load 0)"} · ${s.loadHoldPerCore ? `new cpu runs wait over a load of ${s.loadHoldPerCore} × the cores while one is going` : "no per-core load hold (load_hold_per_core 0)"} · ${s.maxStartLoad ? `no run starts at a load of ${s.maxStartLoad} or more (starts anyway after ${s.maxStartWaitMinutes ? `${s.maxStartWaitMinutes} min` : "no limit"})` : "no start ceiling (max_start_load 0)"} · leftovers killed ${s.reapGraceSeconds} s after a run ends · flagged ${s.overrunMarginMinutes} min past its estimate, in the bell past ${s.overrunBellMultiple}× it · CI runners renew every ${s.remoteRenewSeconds} s, taken back after ${s.remoteLapseSeconds} s, at most ${s.remoteMaxSlots} slots and ${s.remoteMaxAsks} asks each · ${s.priorityMax === 0 ? "release priority: off (priority_max 0)" : `release priority: ${s.priorityMax} per kind at a time, ${s.priorityPassLimitMinutes ? `never past a marked run waiting ${s.priorityPassLimitMinutes} min` : "never past another marked run"}, ${s.releasePassOtherKindMinutes ? `past the other kind's earlier runs waiting up to ${s.releasePassOtherKindMinutes} min` : "never past the other kind"}, ${s.priorityAgents ? "agents and people" : "people only"} may ask`} · test boxes checked within ${s.boxCheckTimeoutSeconds} s, a held or unreachable one checked again after ${s.boxRecheckSeconds} s · browser runs need a container: ${s.browserContainerStrict ? "yes, strict" : s.browserRequiresContainer ? "yes" : "no"} · a browser run with no --box: ${s.browserBoxDefault === "any" ? "here or a test box" : "here only"}${s.browserHostOnly ? `, kept here: ${s.browserHostOnly}` : ""}${
      s.classes
        ? ` · classes, highest first: ${s.classes.order.join(", ")}${s.classMap ? ` (${s.classMap})` : ""}${s.classWindows ? `, windows ${s.classWindows}` : ""}`
        : ""
    }`,
  );
  return 0;
}

export async function cmdGate(
  args: string[],
  d: GateDeps = realGateDeps(),
): Promise<number> {
  try {
    switch (args[0]) {
      case "run":
        return await run(args.slice(1), d);
      case "status":
        return status(args.slice(1), d);
      case "end":
        return await end(args.slice(1), d);
      case "box":
        return await boxCmd(args.slice(1), d);
      case "yield":
        return yieldPlace(args.slice(1), d);
      case "runner":
        return runnerCmd(args.slice(1), d);
      case "settings":
        return await settings(args.slice(1), d);
      default:
        d.err(`usage: ${GATE_HELP.usage}`);
        return 2;
    }
  } catch (e) {
    if (e instanceof GateUsage) {
      d.err(`gate: ${e.message}`);
      return 2;
    }
    d.err(`gate: ${(e as Error).message}`);
    return 1;
  }
}
