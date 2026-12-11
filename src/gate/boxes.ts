import { spawn } from "child_process";
import { createHash, randomBytes } from "crypto";
import * as fs from "fs";
import * as net from "net";
import * as os from "os";
import * as path from "path";
import { connect as tlsConnect } from "tls";
import { writeFileAtomic } from "../shared/atomic-write.js";
import {
  clockText,
  glob,
  inWindow,
  items,
  parseWindow,
  windowHeld,
  windowOpens,
} from "./classes.js";
import {
  loadHold,
  memoryHold,
  swapHold,
  passesSwapHold,
  localRoom,
  queueOrder,
  type GateEntry,
  type GateSettings,
} from "./rules.js";

export const BOX_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export interface GateBox {
  name: string;
  ssh?: string;
  ssh_port?: number;
  ssh_identity?: string;
  playwright?: string;
  browser_slots: number;
  hold_file?: string;
  time_scale?: number;
  min_free_mem_mb?: number;
  playwright_version?: string;
  playwright_endpoints?: Record<string, string>;
  window?: string;
  enabled?: boolean;
  recheck_seconds?: number;
}

export const BOX_LIMITS = {
  browser_slots: { min: 1, max: 64 },
  ssh_port: { min: 1, max: 65535 },
  time_scale: { min: 1, max: 10 },
  min_free_mem_mb: { min: 0, max: 1024 * 1024 },
  recheck_seconds: { min: 1, max: 24 * 3600 },
} as const;

export const BOX_MIN_FREE_MEM_MB = 2048;

export const BOX_CHECK_CAP_MS = 25_000;

const PW_VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}(?:-[A-Za-z0-9.-]{1,40})?$/;
const PW_ENDPOINT_VERSION =
  /^\d{1,4}\.\d{1,4}(?:\.\d{1,4}(?:-[A-Za-z0-9.-]{1,40})?)?$/;

export function pwServes(endpoint: string, client: string): boolean {
  return (
    endpoint === client ||
    client.startsWith(endpoint + ".") ||
    endpoint.startsWith(client + ".")
  );
}

export function boxEndpoints(
  b: Pick<
    GateBox,
    "playwright" | "playwright_version" | "playwright_endpoints"
  >,
): { version?: string; ws: string }[] {
  if (b.playwright_endpoints)
    return Object.entries(b.playwright_endpoints).map(([version, ws]) => ({
      version,
      ws,
    }));
  return b.playwright
    ? [
        {
          ...(b.playwright_version ? { version: b.playwright_version } : {}),
          ws: b.playwright,
        },
      ]
    : [];
}

export function boxEndpointFor(
  b: Pick<
    GateBox,
    "playwright" | "playwright_version" | "playwright_endpoints"
  >,
  pwVersion?: string,
): string | undefined {
  if (!b.playwright_endpoints) return b.playwright;
  if (!pwVersion) return undefined;
  return boxEndpoints(b).find((x) => pwServes(x.version!, pwVersion))?.ws;
}

export function boxSkipReason(
  e: { pwVersion?: string },
  b: Pick<GateBox, "playwright_version" | "playwright_endpoints">,
): string {
  return versionSkip(
    e.pwVersion,
    b.playwright_endpoints
      ? { versions: Object.keys(b.playwright_endpoints) }
      : { version: b.playwright_version },
  );
}

function versionSkip(
  client: string | undefined,
  b: { version?: string; versions?: string[] },
): string {
  if (!client)
    return b.versions ? "Playwright version unknown: pass --pw-version" : "";
  if (b.versions)
    return b.versions.some((v) => pwServes(v, client))
      ? ""
      : `client ${client}: box serves ${b.versions.join(", ")}`;
  return b.version && majorMinor(client) !== majorMinor(b.version)
    ? `client ${client} ≠ server ${b.version}`
    : "";
}

export function boxCouldServe(
  boxes: GateBox[],
  pwVersion: string | undefined,
  only?: string[],
): boolean {
  return boxes.some(
    (b) =>
      b.enabled !== false &&
      (!only || only.includes(b.name)) &&
      !versionSkip(
        pwVersion,
        b.playwright_endpoints
          ? { versions: Object.keys(b.playwright_endpoints) }
          : { version: b.playwright_version },
      ),
  );
}

const majorMinor = (v: string) =>
  v.split("-")[0]!.split(".").slice(0, 2).join(".");

function wsProblem(pw: string): string {
  let u: URL | null = null;
  try {
    u = new URL(pw);
  } catch {
    /* empty */
  }
  if (!u || (u.protocol !== "ws:" && u.protocol !== "wss:") || !u.hostname)
    return "is a ws:// or wss:// address";
  if (u.username || u.password) return "address carries no login or password";
  return "";
}

export interface BoxSettings {
  boxCheckTimeoutSeconds: number;
  boxRecheckSeconds: number;
}

export const BOX_DEFAULTS: BoxSettings = {
  boxCheckTimeoutSeconds: 8,
  boxRecheckSeconds: 30,
};

const SSH_DEST = /^(?:[A-Za-z0-9._-]{1,64}@)?[A-Za-z0-9][A-Za-z0-9.-]{0,252}$/;
// eslint-disable-next-line no-control-regex
const PLAIN_PATH = /^(?!-)[^"'*?[\]\u0000-\u001f\u007f]{1,512}$/;

export function checkBox(
  v: unknown,
): { ok: true; box: GateBox } | { ok: false; error: string } {
  if (!v || typeof v !== "object" || Array.isArray(v))
    return { ok: false, error: "a box is an object" };
  const o = v as Record<string, unknown>;
  const name = typeof o.name === "string" ? o.name.trim() : "";
  if (!BOX_NAME_RE.test(name))
    return {
      ok: false,
      error:
        "a box's name is letters, digits, dot, dash or underscore (at most 64)",
    };
  const box: GateBox = { name, browser_slots: 1 };
  const str = (k: string) =>
    typeof o[k] === "string" && (o[k] as string).trim()
      ? (o[k] as string).trim()
      : undefined;
  const ssh = str("ssh");
  if (ssh !== undefined) {
    if (!SSH_DEST.test(ssh))
      return {
        ok: false,
        error: `box ${name}: ssh is login@host or host (no options)`,
      };
    box.ssh = ssh;
  }
  const pw = str("playwright");
  if (pw !== undefined) {
    const bad = wsProblem(pw);
    if (bad)
      return {
        ok: false,
        error: `box ${name}: playwright ${bad}`,
      };
    box.playwright = pw;
  }
  const eps = o.playwright_endpoints;
  if (eps !== undefined && eps !== null) {
    if (typeof eps !== "object" || Array.isArray(eps))
      return {
        ok: false,
        error: `box ${name}: playwright_endpoints is version → ws:// address`,
      };
    const list = Object.entries(eps as Record<string, unknown>);
    if (!list.length)
      return {
        ok: false,
        error: `box ${name}: playwright_endpoints names at least one version`,
      };
    if (box.playwright || str("playwright_version") !== undefined)
      return {
        ok: false,
        error: `box ${name}: give playwright_endpoints, or playwright (and playwright_version), not both`,
      };
    const map: Record<string, string> = {};
    for (const [v, ws] of list) {
      const version = v.trim();
      if (!PW_ENDPOINT_VERSION.test(version))
        return {
          ok: false,
          error: `box ${name}: playwright_endpoints: ${version.slice(0, 48)} is not a version like 1.61 or 1.61.0`,
        };
      const bad =
        typeof ws === "string" && ws.trim()
          ? wsProblem(ws.trim())
          : "is a ws:// or wss:// address";
      if (bad)
        return {
          ok: false,
          error: `box ${name}: playwright_endpoints ${version} ${bad}`,
        };
      map[version] = (ws as string).trim();
    }
    box.playwright_endpoints = map;
  }
  if (!box.ssh && !box.playwright && !box.playwright_endpoints)
    return {
      ok: false,
      error: `box ${name}: say how Den reaches it (ssh, or a playwright address)`,
    };
  for (const k of ["ssh_identity", "hold_file"] as const) {
    let p = str(k);
    if (p === undefined) continue;
    if (!PLAIN_PATH.test(p))
      return {
        ok: false,
        error: `box ${name}: ${k} is a plain path (no quotes, wildcards or leading dash)`,
      };
    if (k === "hold_file" && p.startsWith("~")) {
      if (!p.startsWith("~/") || p.length === 2)
        return {
          ok: false,
          error: `box ${name}: hold_file can start with ~ only as ~/ (the home folder of the box's ssh login); give a path in that folder, or an absolute one`,
        };
      p = p.slice(2);
      if (!PLAIN_PATH.test(p))
        return {
          ok: false,
          error: `box ${name}: ${k} is a plain path (no quotes, wildcards or leading dash)`,
        };
    }
    if (k === "hold_file" && /^\/+[^/]*$/.test(p))
      return {
        ok: false,
        error: `box ${name}: hold_file goes in a folder, not right under /`,
      };
    box[k] = p;
  }
  if (box.hold_file && !box.ssh)
    return {
      ok: false,
      error: `box ${name}: a hold file is read over ssh; set ssh too`,
    };
  const pv = str("playwright_version");
  if (pv !== undefined) {
    if (!PW_VERSION.test(pv))
      return {
        ok: false,
        error: `box ${name}: playwright_version is a version like 1.48.0`,
      };
    box.playwright_version = pv;
  }
  const win = o.window;
  if (typeof win === "string" && win.trim()) {
    const w = parseWindow(win);
    if (!w)
      return {
        ok: false,
        error: `box ${name}: window is HH:MM-HH:MM, this machine's time (like 00:00-08:00)`,
      };
    if (w.from === w.to)
      return {
        ok: false,
        error: `box ${name}: its window opens and closes at the same time`,
      };
    box.window = `${clockText(w.from)}-${clockText(w.to)}`;
  } else if (win !== undefined && win !== null && win !== "")
    return {
      ok: false,
      error: `box ${name}: window is HH:MM-HH:MM, this machine's time (like 00:00-08:00)`,
    };
  if (o.enabled !== undefined && o.enabled !== null) {
    if (typeof o.enabled !== "boolean")
      return { ok: false, error: `box ${name}: enabled is true or false` };
    if (!o.enabled) box.enabled = false;
  }
  for (const k of [
    "browser_slots",
    "ssh_port",
    "time_scale",
    "min_free_mem_mb",
    "recheck_seconds",
  ] as const) {
    const x = o[k];
    if (x === undefined || x === null) continue;
    const l = BOX_LIMITS[k];
    if (
      typeof x !== "number" ||
      !Number.isFinite(x) ||
      x < l.min ||
      x > l.max ||
      (k !== "time_scale" && !Number.isInteger(x))
    )
      return {
        ok: false,
        error: `box ${name}: ${k} is ${k === "time_scale" ? "a number" : "a whole number"} from ${l.min} to ${l.max}`,
      };
    box[k] = x;
  }
  return { ok: true, box };
}

export function boxesOf(raw: unknown): GateBox[] {
  if (!Array.isArray(raw)) return [];
  const out: GateBox[] = [];
  const seen = new Set<string>();
  for (const v of raw) {
    const c = checkBox(v);
    if (!c.ok || seen.has(c.box.name)) continue;
    seen.add(c.box.name);
    out.push(c.box);
  }
  return out;
}

export type BoxOff =
  | { why: "off" }
  | { why: "window"; opens: string; opensAt: number };

export function boxOff(
  box: Pick<GateBox, "enabled" | "window">,
  now: number,
): BoxOff | null {
  if (box.enabled === false) return { why: "off" };
  const w = box.window ? parseWindow(box.window) : undefined;
  if (!w || w.from === w.to || inWindow(w, now)) return null;
  return {
    why: "window",
    opens: clockText(w.from),
    opensAt: windowOpens(w, now),
  };
}

export function boxRecheckSeconds(
  box: Pick<GateBox, "recheck_seconds">,
  s: Pick<BoxSettings, "boxRecheckSeconds">,
): number {
  return box.recheck_seconds ?? s.boxRecheckSeconds;
}

export interface BoxState {
  state: "open" | "held" | "unreachable" | "low" | "unknown";
  reason?: string;
  at: string;
}

export interface BoxCap {
  name: string;
  slots: number;
  open: boolean;
  version?: string;
  versions?: string[];
}

export function boxCapOf(b: GateBox, open: boolean): BoxCap {
  return {
    name: b.name,
    slots: b.browser_slots,
    open,
    ...(b.playwright_endpoints
      ? { versions: Object.keys(b.playwright_endpoints) }
      : b.playwright_version
        ? { version: b.playwright_version }
        : {}),
  };
}

function placesOf(e: GateEntry, boxes: BoxCap[]): string[] {
  if (e.kind !== "browser") return ["local"];
  const w = e.where ?? "local";
  if (w === "local") return ["local"];
  const fits = boxes.filter(
    (b) =>
      !versionSkip(e.pwVersion, b) &&
      (!e.onlyBoxes || e.onlyBoxes.includes(b.name)),
  );
  if (w === "any") {
    const names = fits.map((b) => b.name);
    return e.boxesOnly ? names : ["local", ...names];
  }
  return fits.some((b) => b.name === w) ? [w] : [];
}

export function assign(
  entries: GateEntry[],
  s: Pick<GateSettings, "cpuSlots"> &
    Partial<
      Pick<
        GateSettings,
        | "cpuSlotsBesideBrowser"
        | "cpuSlotsBesideReleaseBrowser"
        | "localBrowserSlots"
        | "priorityMax"
        | "priorityPassLimitMinutes"
        | "releasePassOtherKindMinutes"
        | "classes"
        | "cpuHoldLoad"
        | "loadHoldPerCore"
        | "memoryFreeMinPercent"
        | "swapHoldGb"
        | "swapGrowGb"
        | "swapGrowWindowSeconds"
      >
    >,
  now: number,
  boxes: BoxCap[] = [],
  load?: number,
  cores?: number,
  freeMem?: number | null,
  swapGb?: number | null,
  swapGrewGb?: number,
): { id: string; box?: string }[] {
  const holders = entries.filter((e) => e.grantedAt);
  const room = localRoom(entries, s);
  const used: Record<string, number> = {};
  for (const h of holders) if (h.box) used[h.box] = (used[h.box] ?? 0) + 1;
  const key = (place: string, kind: GateEntry["kind"]) =>
    place === "local" ? `local:${kind}` : place;
  const reserved = new Set<string>();
  const out: { id: string; box?: string }[] = [];
  const cap = (n: string) => boxes.find((b) => b.name === n);
  const memHeld = !!memoryHold(entries, s, freeMem);
  const swap = swapHold(entries, s, swapGb, {
    free: freeMem,
    grewGb: swapGrewGb,
  });
  const here = (w: GateEntry) =>
    !memHeld && (!swap || passesSwapHold(w, swap)) && room.fits(w);
  const free = (place: string, w: GateEntry): boolean => {
    if (reserved.has(key(place, w.kind))) return false;
    if (place === "local") return here(w);
    const b = cap(place);
    return !!b && b.open && (used[place] ?? 0) < b.slots;
  };
  const held = windowHeld(entries, s.classes, now);
  const cpuHeld = !!loadHold(entries, s, load, cores);
  for (const w of queueOrder(entries, s, now)) {
    if (held.has(w.id)) continue;
    if (cpuHeld && w.kind === "cpu" && !w.priority) continue;
    const places = placesOf(w, boxes);
    const at = places.find((p) => free(p, w));
    if (at === undefined) {
      for (const p of places) reserved.add(key(p, w.kind));
      if (places.includes("local")) room.wait(w);
      continue;
    }
    if (at === "local") {
      room.take(w);
      out.push({ id: w.id });
    } else {
      used[at] = (used[at] ?? 0) + 1;
      out.push({ id: w.id, box: at });
    }
  }
  return out;
}

export function boxesWanted(
  entries: GateEntry[],
  s: Pick<GateSettings, "cpuSlots"> &
    Partial<
      Pick<
        GateSettings,
        | "cpuSlotsBesideBrowser"
        | "cpuSlotsBesideReleaseBrowser"
        | "localBrowserSlots"
        | "priorityMax"
        | "priorityPassLimitMinutes"
        | "releasePassOtherKindMinutes"
        | "classes"
      >
    >,
  now: number,
  boxes: BoxCap[],
): string[] {
  const asIfOpen = boxes.map((b) => ({ ...b, open: true }));
  const got = new Set<string>();
  for (const a of assign(entries, s, now, asIfOpen)) if (a.box) got.add(a.box);
  return [...got];
}

export type BoxProbe = (
  box: GateBox,
  timeoutMs: number,
) => Promise<{
  state: BoxState["state"];
  reason?: string;
  freeMemMb?: number;
}>;

export function withMemory(
  box: GateBox,
  r: Awaited<ReturnType<BoxProbe>>,
): Awaited<ReturnType<BoxProbe>> {
  const min = box.min_free_mem_mb ?? BOX_MIN_FREE_MEM_MB;
  if (r.state !== "open" || r.freeMemMb === undefined || r.freeMemMb >= min)
    return r;
  return {
    state: "low",
    reason: `box low on memory: ${Math.floor(r.freeMemMb)} MB free, needs ${min} MB`,
    freeMemMb: r.freeMemMb,
  };
}

const oneLine = (s: string) =>
  s
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ")
    .trim()
    .slice(0, 200);

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

function wsReach(
  u: URL,
  timeoutMs: number,
): Promise<{ state: BoxState["state"]; reason?: string }> {
  const tls = u.protocol === "wss:";
  const port = Number(u.port) || (tls ? 443 : 80);
  const capMs = Math.max(1, Math.min(timeoutMs, BOX_CHECK_CAP_MS));
  const key = randomBytes(16).toString("base64");
  const accept = createHash("sha1")
    .update(key + WS_GUID)
    .digest("base64");
  const where = `${u.hostname}:${port}`;
  return new Promise((resolve) => {
    const sock: net.Socket = tls
      ? tlsConnect({ host: u.hostname, port, servername: u.hostname })
      : net.connect({ host: u.hostname, port });
    let head = "";
    let settled = false;
    const done = (v: { state: BoxState["state"]; reason?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      sock.destroy();
      resolve(v);
    };
    const timer = setTimeout(
      () =>
        done({
          state: "unreachable",
          reason: `no websocket upgrade from ${where} in ${Math.max(1, Math.round(capMs / 1000))} s`,
        }),
      capMs,
    );
    sock.once(tls ? "secureConnect" : "connect", () => {
      const host = u.port ? `${u.hostname}:${u.port}` : u.hostname;
      sock.write(
        `GET ${u.pathname || "/"}${u.search} HTTP/1.1\r\n` +
          `Host: ${host}\r\n` +
          "Upgrade: websocket\r\n" +
          "Connection: Upgrade\r\n" +
          `Sec-WebSocket-Key: ${key}\r\n` +
          "Sec-WebSocket-Version: 13\r\n\r\n",
      );
    });
    sock.on("data", (d: Buffer) => {
      head += d.toString("latin1");
      const end = head.indexOf("\r\n\r\n");
      if (end < 0 && head.length < 8192) return;
      const lines = head.slice(0, end < 0 ? 8192 : end).split("\r\n");
      const status = /^HTTP\/1\.[01] (\d{3})/.exec(lines[0] ?? "")?.[1];
      const got = lines
        .map((l) => /^sec-websocket-accept:\s*(\S+)/i.exec(l)?.[1])
        .find(Boolean);
      if (status === "101" && got === accept) return done({ state: "open" });
      done({
        state: "unreachable",
        reason: oneLine(
          status === "101"
            ? `${where}: a websocket upgrade with the wrong accept key`
            : `${where}: no websocket upgrade (${lines[0] || "no answer"})`,
        ),
      });
    });
    sock.once("end", () =>
      done({
        state: "unreachable",
        reason: `${where}: no websocket upgrade (closed without an answer)`,
      }),
    );
    sock.once("error", (e) =>
      done({
        state: "unreachable",
        reason: oneLine(`${where}: ${e.message}`),
      }),
    );
  });
}

export function memAvailableMb(text: string): number | undefined {
  const m = /^MemAvailable:\s+(\d+)\s*kB/m.exec(text);
  return m ? Number(m[1]) / 1024 : undefined;
}

export function linuxFreeMb(text: string): number | undefined {
  const avail = memAvailableMb(text);
  if (avail !== undefined) return avail;
  const kb = (label: string) => {
    const m = new RegExp(`^${label}:\\s+(\\d+)\\s*kB`, "m").exec(text);
    return m ? Number(m[1]) : undefined;
  };
  const parts = [kb("MemFree"), kb("Buffers"), kb("Cached")];
  if (parts.some((n) => n === undefined)) return undefined;
  return (parts as number[]).reduce((a, b) => a + b, 0) / 1024;
}

export function macFreeMb(text: string): number | undefined {
  const pages = (label: string) => {
    const m = new RegExp(`^Pages ${label}:\\s+(\\d+)\\.?\\s*$`, "m").exec(text);
    return m ? Number(m[1]) : undefined;
  };
  const free = pages("free");
  if (free === undefined) return undefined;
  const sysctl = /^\s*(\d{3,7})\s*$/m.exec(text)?.[1];
  const header = /page size of (\d+) bytes/.exec(text)?.[1];
  const size = Number(sysctl ?? header);
  if (!Number.isInteger(size) || size < 512) return undefined;
  const n = free + (pages("inactive") ?? 0) + (pages("speculative") ?? 0);
  return (n * size) / (1024 * 1024);
}

export function homeRelative<T extends string | undefined>(p: T): T {
  return (p && p.startsWith("~/") ? p.slice(2) : p) as T;
}

export function holdDirOf(box: GateBox): string {
  const f = homeRelative(box.hold_file);
  if (!f) return "";
  const i = f.lastIndexOf("/");
  return i < 0 ? "" : f.slice(0, i) || "/";
}

export function marksDirOf(box: GateBox): string {
  return `${homeRelative(box.hold_file) ?? "den-hold"}.jobs`;
}

export function holdReading(
  holdFile: string,
  holdDir: string,
  marksDir: string,
  r: { out: string; err: string },
): { gone: true; why?: undefined } | { gone: false; why?: string } {
  const folder = holdDir || ".";
  const base = holdFile.slice(holdFile.lastIndexOf("/") + 1);
  const cantSee = (what: string) => ({
    gone: false as const,
    why: `its hold file can't be checked (${what}), so it counts as held`,
  });
  if (r.out.length >= 65536 || r.err.length >= 4096)
    return cantSee("sftp said more than the gate reads");
  const other = r.err
    .split("\n")
    .map((l) => l.trim())
    .filter(
      (l) =>
        l &&
        !/^open local /.test(l) &&
        !l.includes("/proc/meminfo") &&
        !(
          /^Can't ls: ".*" not found$/.test(l) &&
          (l.endsWith(`/${marksDir}" not found`) ||
            l.endsWith(`"${marksDir}" not found`))
        ),
    );
  if (other.length) return cantSee(`${folder}: ${oneLine(other[0])}`);
  const out = r.out.split("\n").map((l) => l.trim());
  if (holdDir && out.includes(holdDir))
    return cantSee(`${holdDir} is a file, not a folder`);
  if (out.includes(`${folder}/${base}`)) return { gone: false };
  return { gone: true };
}

const MARK_LINE = /^(?:.*\.jobs\/)?([A-Za-z0-9][A-Za-z0-9_-]{0,63})$/;

export const MAC_MEM_COMMAND =
  "/usr/bin/vm_stat && /usr/sbin/sysctl -n hw.pagesize";

function runOnce(
  start: typeof spawn,
  cmd: string,
  args: string[],
  stdin: string,
  capMs: number,
): Promise<{
  code: number | null;
  out: string;
  err: string;
  failed?: string;
  timedOut?: boolean;
}> {
  return new Promise((resolve) => {
    let err = "";
    let out = "";
    let settled = false;
    const finish = (v: Awaited<ReturnType<typeof runOnce>>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(v);
    };
    const k = start(cmd, args, { stdio: ["pipe", "pipe", "pipe"] });
    const timer = setTimeout(() => {
      k.kill("SIGKILL");
      finish({ code: null, out, err, timedOut: true });
    }, capMs);
    k.stdout?.on("data", (d: Buffer) => {
      if (out.length < 65536) out += d.toString("utf-8");
    });
    k.stderr?.on("data", (d: Buffer) => {
      if (err.length < 4096) err += d.toString("utf-8");
    });
    k.on("error", (e: Error) =>
      finish({ code: null, out, err, failed: e.message }),
    );
    k.on("close", (code: number | null) => finish({ code, out, err }));
    k.stdin?.end(stdin);
  });
}

export function sftpProbe(
  start: typeof spawn,
  tmpRoot: () => string = os.tmpdir,
): BoxProbe {
  return async (box, timeoutMs) => {
    if (!box.ssh) return wsReach(new URL(boxEndpoints(box)[0]!.ws), timeoutMs);
    const capMs = Math.max(1, Math.min(timeoutMs, BOX_CHECK_CAP_MS));
    const deadline = Date.now() + capMs;
    const secs = Math.max(1, Math.round(capMs / 1000));
    const conn = (port: string) => [
      "-o",
      "BatchMode=yes",
      "-o",
      `ConnectTimeout=${secs}`,
      ...(box.ssh_port ? [port, String(box.ssh_port)] : []),
      ...(box.ssh_identity ? ["-i", box.ssh_identity] : []),
      "--",
      box.ssh!,
    ];
    const noAnswer = {
      state: "unreachable" as const,
      reason: `no answer over ssh in ${secs} s`,
    };
    let dir: string;
    try {
      dir = fs.mkdtempSync(path.join(tmpRoot(), "den-box-"));
      fs.chmodSync(dir, 0o700);
    } catch (e) {
      return {
        state: "unknown",
        reason: oneLine(
          `memory unknown: no private folder: ${(e as Error).message}`,
        ),
      };
    }
    const meminfo = path.join(dir, "meminfo");
    const holdDir = holdDirOf(box);
    const holdFile = homeRelative(box.hold_file);
    if (/["\\\r\n]/.test(meminfo)) {
      fs.rmSync(dir, { recursive: true, force: true });
      return {
        state: "unknown",
        reason:
          "memory unknown: the temp folder's path can't go in an sftp batch",
      };
    }
    let r: Awaited<ReturnType<typeof runOnce>>;
    let memText = "";
    try {
      r = await runOnce(
        start,
        "sftp",
        ["-q", "-b", "-", ...conn("-P")],
        (holdFile ? `-ls -1 "${holdDir || "."}"\n` : "") +
          `-ls -1 "${marksDirOf(box)}"\n` +
          `-get /proc/meminfo "${meminfo}"\n`,
        capMs,
      );
      try {
        const fd = fs.openSync(meminfo, "r");
        try {
          const buf = Buffer.alloc(65536);
          memText = buf.toString(
            "utf-8",
            0,
            fs.readSync(fd, buf, 0, buf.length, 0),
          );
        } finally {
          fs.closeSync(fd);
        }
      } catch {
        /* empty */
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    if (r.timedOut) return noAnswer;
    if (r.failed)
      return { state: "unreachable", reason: oneLine(`sftp: ${r.failed}`) };
    if (r.code !== 0)
      return {
        state: "unreachable",
        reason:
          oneLine(r.err.split("\n").filter(Boolean).pop() ?? "") ||
          `ssh to ${box.ssh} failed (exit ${r.code})`,
      };
    const lines = r.err.split("\n");
    const marksDir = marksDirOf(box);
    const holdCheck = holdFile
      ? holdReading(holdFile, holdDir, marksDir, r)
      : { gone: true as const };
    const holdGone = holdCheck.gone;
    const noMeminfo = lines.some(
      (l) =>
        !/^open local /.test(l) &&
        l.includes("/proc/meminfo") &&
        /not found|no such file/i.test(l),
    );
    const localFail = lines.find((l) => /^open local /.test(l));
    const marks = r.out
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => MARK_LINE.test(l));
    let freeMemMb = linuxFreeMb(memText);
    const mem = () => (freeMemMb === undefined ? {} : { freeMemMb });
    if (holdFile && !holdGone)
      return {
        state: "held",
        reason: holdCheck.why ?? `its hold file (${holdFile}) is there`,
        ...mem(),
      };
    if (marks.length)
      return {
        state: "held",
        reason: `a CI job is running on it (${marks.length} in ${marksDirOf(box)})`,
        ...mem(),
      };
    if ((box.min_free_mem_mb ?? BOX_MIN_FREE_MEM_MB) <= 0)
      return { state: "open", ...mem() };
    let why = localFail
      ? oneLine(
          `the copy of /proc/meminfo couldn't be written here: ${localFail.replace(/^open local "[^"]*":\s*/, "")}`,
        )
      : memText.trim() === ""
        ? "/proc/meminfo came back empty"
        : "/proc/meminfo has neither MemAvailable nor MemFree, Buffers and Cached";
    if (freeMemMb === undefined && noMeminfo) {
      const left = deadline - Date.now();
      if (left <= 0) return noAnswer;
      const m = await runOnce(
        start,
        "ssh",
        ["-T", ...conn("-p"), MAC_MEM_COMMAND],
        "",
        left,
      );
      if (m.timedOut) return noAnswer;
      freeMemMb = m.code === 0 ? macFreeMb(m.out) : undefined;
      why =
        m.code === 0
          ? "vm_stat gave nothing Den can read"
          : oneLine(
              `vm_stat failed: ${m.failed ?? (m.err.split("\n").filter(Boolean).pop() || `exit ${m.code}`)}`,
            );
    }
    if (freeMemMb === undefined)
      return { state: "unknown", reason: `memory unknown: ${why}` };
    return { state: "open", ...mem() };
  };
}

export const realBoxProbe: BoxProbe = sftpProbe(spawn);

export function readBoxStates(dir: string): Record<string, BoxState> {
  try {
    const v = JSON.parse(
      fs.readFileSync(path.join(dir, "boxes-state.json"), "utf-8"),
    ) as unknown;
    return v && typeof v === "object" && !Array.isArray(v)
      ? (v as Record<string, BoxState>)
      : {};
  } catch {
    return {};
  }
}

export function writeBoxStates(
  dir: string,
  states: Record<string, BoxState>,
): void {
  writeFileAtomic(
    path.join(dir, "boxes-state.json"),
    JSON.stringify(states, null, 2) + "\n",
  );
}

export function freshNo(
  st: BoxState | undefined,
  now: number,
  recheckSeconds: number,
): boolean {
  return (
    !!st &&
    st.state !== "open" &&
    now - Date.parse(st.at) < recheckSeconds * 1000
  );
}

export function freshYes(
  st: BoxState | undefined,
  now: number,
  recheckSeconds: number,
): boolean {
  return (
    !!st &&
    st.state === "open" &&
    now - Date.parse(st.at) < recheckSeconds * 1000
  );
}

export function boxEnv(
  box: GateBox,
  pwVersion?: string,
): Record<string, string> {
  const ws = boxEndpointFor(box, pwVersion);
  return {
    DEN_GATE_BOX: box.name,
    DEN_GATE_TIME_SCALE: String(box.time_scale ?? 1),
    ...(ws ? { DEN_PW_WS: ws, DEN_PW_EXPOSE: "<loopback>" } : {}),
    ...(box.ssh ? { DEN_GATE_BOX_SSH: box.ssh } : {}),
  };
}

type HostOnlyRule = { project?: string; label?: string; text: string };

export function parseHostOnly(s: string): HostOnlyRule[] | string {
  const out: HostOnlyRule[] = [];
  for (const it of items(s)) {
    if (it.length > 120 || it.includes("="))
      return `"${it.slice(0, 60)}" is not <project> or label:<pattern>`;
    if (it.startsWith("label:")) {
      const pattern = it.slice(6).trim();
      if (!pattern) return `"${it}" needs a label pattern`;
      out.push({ label: pattern, text: it });
    } else out.push({ project: it, text: it });
  }
  return out;
}

export function hostOnlyMatch(
  e: { project?: string; label: string },
  setting: string,
): HostOnlyRule | undefined {
  const rules = parseHostOnly(setting);
  if (typeof rules === "string") return undefined;
  return rules.find((r) =>
    r.label
      ? glob(r.label).test(e.label)
      : r.project === "*" || (!!e.project && r.project === e.project),
  );
}

export function checkBoxDefault(v: string): string | null {
  const t = v.trim();
  return t === "any" || t === "local"
    ? null
    : `any or local, not ${t.slice(0, 40)}`;
}

export function defaultPlace(o: {
  setting: "any" | "local";
  hostOnly: string;
  label: string;
  project?: string;
  boxes: GateBox[];
  baseUrl: boolean;
  pwVersion?: string;
  ownBrowser?: string;
  now?: number;
}): {
  where?: "any";
  why?: string;
  only?: string[];
  skipped?: string;
} {
  if (o.setting === "local" || !o.boxes.length) return {};
  const rule = hostOnlyMatch(o, o.hostOnly);
  if (rule)
    return {
      why: rule.label
        ? `${o.label} is host-only (browser_host_only ${rule.text})`
        : `project ${o.project ?? "*"} is host-only (browser_host_only ${rule.text})`,
    };
  if (o.ownBrowser) return { why: o.ownBrowser };
  if (!o.baseUrl)
    return { why: "no --base-url, so a test box can't reach the app" };
  if (!o.pwVersion)
    return {
      why: "this run's Playwright version is unknown: pass --pw-version",
    };
  const skips = o.boxes.map((b) => ({
    name: b.name,
    reason: defaultSkip(b, o.pwVersion, o.now ?? Date.now()),
  }));
  const said = skips
    .filter((x) => x.reason)
    .map((x) => x.reason)
    .join("; ");
  if (skips.every((x) => x.reason))
    return { why: oneLine(`no test box can take it: ${said}`) };
  if (!said) return { where: "any" };
  return {
    where: "any",
    only: skips.filter((x) => !x.reason).map((x) => x.name),
    skipped: oneLine(said),
  };
}

function defaultSkip(
  b: GateBox,
  pwVersion: string | undefined,
  now: number,
): string {
  const off = boxOff(b, now);
  if (off)
    return off.why === "off"
      ? `box ${b.name}: turned off`
      : `box ${b.name}: outside its window (opens ${off.opens})`;
  if (!b.playwright_version && !b.playwright_endpoints)
    return `box ${b.name} declares no Playwright version`;
  const v = boxSkipReason({ pwVersion }, b);
  return v ? `box ${b.name}: ${v}` : "";
}
