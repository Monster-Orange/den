#!/usr/bin/env node
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULTS = Object.freeze({
  pingMs: 20_000,
  deadMs: 60_000,
  missed: 3,
  killGraceMs: 5_000,
  scanMs: 5_000,
  sweepMs: 30_000,
  readyMs: 60_000,
});

const BROWSER_PATH = "/ms-playwright/";

export function listProcs() {
  if (fs.existsSync("/proc/self/stat")) {
    const out = [];
    for (const d of fs.readdirSync("/proc")) {
      if (!/^\d+$/.test(d)) continue;
      try {
        const stat = fs.readFileSync(`/proc/${d}/stat`, "utf8");
        const f = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
        const cmd = fs
          .readFileSync(`/proc/${d}/cmdline`, "utf8")
          .split("\0")
          .join(" ")
          .trim();
        out.push({ pid: Number(d), ppid: Number(f[1]), pgid: Number(f[2]), cmd });
      } catch {
        continue;
      }
    }
    return out;
  }
  const text = execFileSync("ps", ["-A", "-o", "pid=,ppid=,pgid=,command="], {
    encoding: "utf8",
  });
  return text
    .split("\n")
    .map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/))
    .filter(Boolean)
    .map((m) => ({ pid: +m[1], ppid: +m[2], pgid: +m[3], cmd: m[4] }));
}

export function descendants(root, procs = listProcs()) {
  const kids = new Map();
  for (const p of procs) {
    if (!kids.has(p.ppid)) kids.set(p.ppid, []);
    kids.get(p.ppid).push(p);
  }
  const out = [];
  const stack = [root];
  while (stack.length) {
    for (const k of kids.get(stack.pop()) ?? []) {
      out.push(k);
      stack.push(k.pid);
    }
  }
  return out;
}

export function inContainer() {
  if (fs.existsSync("/.dockerenv")) return true;
  try {
    const init = fs.readFileSync("/proc/1/cmdline", "utf8");
    return /docker-init|tini|catatonit/.test(init);
  } catch {
    return false;
  }
}

function signal(pid, sig) {
  try {
    process.kill(pid, sig);
    return true;
  } catch {
    return false;
  }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

export class FrameTracker {
  constructor() {
    this.phase = "http";
    this.head = Buffer.alloc(0);
    this.remaining = 0;
  }

  get atBoundary() {
    return this.phase === "frames" && this.remaining === 0 && this.head.length === 0;
  }

  feed(chunk) {
    let buf = chunk;
    if (this.phase === "http") {
      this.head = Buffer.concat([this.head, buf]);
      const end = this.head.indexOf("\r\n\r\n");
      if (end < 0) return;
      const status = this.head.subarray(0, end).toString("latin1");
      buf = this.head.subarray(end + 4);
      this.head = Buffer.alloc(0);
      this.phase = / 101 /.test(status.split("\r\n")[0]) ? "frames" : "raw";
    }
    if (this.phase !== "frames") return;
    while (buf.length) {
      if (this.remaining > 0) {
        const n = Math.min(this.remaining, buf.length);
        this.remaining -= n;
        buf = buf.subarray(n);
        continue;
      }
      this.head = Buffer.concat([this.head, buf]);
      buf = Buffer.alloc(0);
      const h = this.head;
      if (h.length < 2) return;
      const len7 = h[1] & 0x7f;
      const mask = h[1] & 0x80 ? 4 : 0;
      const ext = len7 === 126 ? 2 : len7 === 127 ? 8 : 0;
      const need = 2 + ext + mask;
      if (h.length < need) return;
      let len = len7;
      if (ext === 2) len = h.readUInt16BE(2);
      if (ext === 8) len = Number(h.readBigUInt64BE(2));
      buf = h.subarray(need);
      this.head = Buffer.alloc(0);
      this.remaining = len;
    }
  }
}

const PING = Buffer.from([0x89, 0x00]);

class Session {
  constructor(front, client) {
    this.front = front;
    this.client = client;
    this.id = ++front.seq;
    this.pending = [];
    this.child = null;
    this.upstream = null;
    this.known = new Map();
    this.frames = new FrameTracker();
    this.lastHeard = Date.now();
    this.unanswered = 0;
    this.ended = false;
    this.timers = [];
    client.setNoDelay(true);
    client.on("data", (d) => this.fromClient(d));
    client.on("close", () => this.end("connection closed"));
    client.on("error", () => this.end("connection error"));
  }

  log(msg) {
    this.front.log(`session ${this.id}: ${msg}`);
  }

  fromClient(d) {
    this.lastHeard = Date.now();
    this.unanswered = 0;
    if (this.upstream?.readyState === "open") this.upstream.write(d);
    else {
      this.pending.push(d);
      if (!this.starting) {
        this.starting = true;
        this.start().catch((e) => this.end(`start failed: ${e.message}`));
      }
    }
  }

  async start() {
    const port = await freePort();
    if (this.ended) return;
    const [cmd, args] = this.front.opts.serverCmd(port);
    this.child = spawn(cmd, args, { detached: true, stdio: ["ignore", "pipe", "pipe"] });
    this.pgid = this.child.pid;
    this.child.on("error", (e) => this.end(`server failed: ${e.message}`));
    this.child.on("exit", (code, sig) => this.end(`server exited (${sig ?? code})`));
    this.child.stderr.on("data", (d) => this.log(`server: ${String(d).trim()}`));
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("server not ready")), this.front.opts.readyMs);
      let seen = "";
      this.child.stdout.on("data", (d) => {
        seen += String(d);
        if (/Listening on/.test(seen)) {
          clearTimeout(t);
          resolve();
        }
      });
      this.child.once("exit", () => {
        clearTimeout(t);
        reject(new Error("server exited before it listened"));
      });
      this.child.once("error", (e) => {
        clearTimeout(t);
        reject(e);
      });
    });
    if (this.ended) return;
    this.upstream = net.connect(port, "127.0.0.1");
    this.upstream.setNoDelay(true);
    this.upstream.on("connect", () => {
      for (const d of this.pending) this.upstream.write(d);
      this.pending = [];
    });
    this.upstream.on("data", (d) => {
      this.frames.feed(d);
      this.client.write(d);
    });
    this.upstream.on("close", () => this.end("server connection closed"));
    this.upstream.on("error", () => this.end("server connection error"));
    const o = this.front.opts;
    this.timers.push(setInterval(() => this.safeTrack(), o.scanMs));
    this.timers.push(setInterval(() => this.ping(), o.pingMs));
    this.log(`server pid ${this.child.pid} on 127.0.0.1:${port}`);
  }

  track(procs = listProcs()) {
    if (!this.child?.pid) return;
    const now = new Map(procs.map((p) => [p.pid, p.cmd]));
    for (const [pid, cmd] of this.known) if (now.get(pid) !== cmd) this.known.delete(pid);
    for (const p of descendants(this.child.pid, procs)) this.known.set(p.pid, p.cmd);
    if (now.has(this.child.pid)) this.known.set(this.child.pid, now.get(this.child.pid));
  }

  safeTrack(procs) {
    try {
      this.track(procs);
      return true;
    } catch (e) {
      this.log(`process list failed: ${e.message}`);
      return false;
    }
  }

  ping() {
    const o = this.front.opts;
    if (this.frames.phase !== "frames") return;
    if (this.unanswered >= o.missed && Date.now() - this.lastHeard >= o.deadMs) {
      this.end(`no answer for ${Math.round((Date.now() - this.lastHeard) / 1000)} s`);
      return;
    }
    if (this.frames.atBoundary) {
      this.client.write(PING);
      this.unanswered++;
    }
  }

  end(reason) {
    if (this.ended) return;
    this.ended = true;
    for (const t of this.timers) clearInterval(t);
    this.front.sessions.delete(this);
    this.client.destroy();
    this.upstream?.destroy();
    if (!this.child?.pid) {
      this.log(`ended (${reason}), no server started`);
      return;
    }
    const listed = this.safeTrack();
    signal(-this.pgid, "SIGTERM");
    if (listed) for (const pid of this.known.keys()) signal(pid, "SIGTERM");
    const known = new Map(this.known);
    const t = setTimeout(() => {
      this.front.pendingKills.delete(t);
      signal(-this.pgid, "SIGKILL");
      let procs = [];
      try {
        procs = listProcs();
      } catch (e) {
        this.log(`process list failed: ${e.message}`);
      }
      let left = 0;
      for (const p of procs) {
        if (known.has(p.pid) && known.get(p.pid) === p.cmd) {
          signal(p.pid, "SIGKILL");
          left++;
        }
      }
      this.log(`ended (${reason}); ${known.size} processes stopped, ${left} needed KILL`);
    }, this.front.opts.killGraceMs);
    this.front.pendingKills.add(t);
  }

  owns(pid) {
    return this.known.has(pid) || (this.child && pid === this.child.pid);
  }
}

export function sweep(front) {
  let procs;
  try {
    procs = listProcs();
  } catch (e) {
    front.log(`sweep: process list failed: ${e.message}`);
    return 0;
  }
  const live = [...front.sessions];
  for (const s of live) s.track(procs);
  let n = 0;
  for (const p of procs) {
    if (p.pid === process.pid || !p.cmd.includes(BROWSER_PATH)) continue;
    if (live.some((s) => s.owns(p.pid))) continue;
    if (live.some((s) => s.child && descendants(s.child.pid, procs).some((d) => d.pid === p.pid)))
      continue;
    if (signal(p.pid, "SIGKILL")) n++;
  }
  if (n) front.log(`sweep: stopped ${n} browser processes no connection owns`);
  return n;
}

export function startFront(options = {}) {
  const opts = { ...DEFAULTS, host: "0.0.0.0", port: 3931, sweep: inContainer(), ...options };
  if (!opts.serverCmd) throw new Error("serverCmd is required");
  const front = {
    opts,
    seq: 0,
    sessions: new Set(),
    pendingKills: new Set(),
    log: opts.log ?? ((m) => process.stdout.write(`pw-front: ${m}\n`)),
  };
  if (opts.sweep) sweep(front);
  const server = net.createServer((c) => front.sessions.add(new Session(front, c)));
  const timers = opts.sweep ? [setInterval(() => sweep(front), opts.sweepMs)] : [];
  front.server = server;
  front.ready = new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(opts.port, opts.host, () => {
      front.port = server.address().port;
      front.log(`listening on ${opts.host}:${front.port}`);
      resolve(front);
    });
  });
  front.close = async () => {
    for (const t of timers) clearInterval(t);
    for (const s of [...front.sessions]) s.end("front closing");
    await new Promise((r) => server.close(() => r()));
    await new Promise((r) => setTimeout(r, opts.killGraceMs + 100));
  };
  return front;
}

export function findCli(version, home = os.homedir()) {
  const npx = path.join(home, ".npm", "_npx");
  for (const d of fs.existsSync(npx) ? fs.readdirSync(npx) : []) {
    const pkg = path.join(npx, d, "node_modules", "playwright", "package.json");
    try {
      if (JSON.parse(fs.readFileSync(pkg, "utf8")).version === version)
        return path.join(path.dirname(pkg), "cli.js");
    } catch {
      continue;
    }
  }
  return null;
}

function main(argv) {
  const val = (flag, def) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : def;
  };
  const version = val("--pw-version", "1.61.1");
  let cli = val("--cli");
  if (!cli) {
    execFileSync("npx", ["-y", `playwright@${version}`, "--version"], { stdio: "ignore" });
    cli = findCli(version);
  }
  if (!cli) throw new Error(`playwright ${version} not found`);
  const front = startFront({
    port: Number(val("--port", "3931")),
    host: val("--host", "0.0.0.0"),
    sweep: argv.includes("--no-sweep") ? false : inContainer(),
    serverCmd: (port) => [
      process.execPath,
      [cli, "run-server", "--port", String(port), "--host", "127.0.0.1"],
    ],
  });
  front.ready.catch((e) => {
    process.stderr.write(`pw-front: ${e.message}\n`);
    process.exit(1);
  });
  const stop = () => front.close().then(() => process.exit(0));
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    process.stderr.write(`pw-front: ${e.message}\n`);
    process.exit(1);
  }
}
