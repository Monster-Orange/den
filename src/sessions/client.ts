import type { ChildProcess } from "child_process";
import { EventEmitter } from "events";
import * as net from "net";
import {
  frame,
  LineReader,
  PROTOCOL_VERSION,
  type HostErrorCode,
  type HostEvent,
} from "./protocol.js";
import type {
  AttachHandlers,
  Attachment,
  SessionInfo,
  SessionPool,
  SessionSignal,
  SessionSpec,
} from "./types.js";

export class HostError extends Error {
  constructor(
    readonly code: HostErrorCode | "closed" | "timeout",
    message: string,
  ) {
    super(message);
    this.name = "HostError";
  }
}

interface Pending {
  resolve(v: Record<string, unknown>): void;
  reject(e: Error): void;
}

let aidSeq = 0;

export class HostClient extends EventEmitter {
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly attachments = new Map<string, AttachHandlers>();
  hostPid = 0;
  hostStartedAt = "";
  hostLaunchd: string | null = null;
  hostDen: string | null | undefined = undefined;
  hostCode: string | null | undefined = undefined;
  hostNode: string | null = null;
  hostPty: { path: string; version: string | null; id: string | null } | null =
    null;

  constructor(private readonly socket: net.Socket) {
    super();
    const reader = new LineReader((line) => this.onLine(line));
    socket.on("data", (c) => {
      if (!reader.push(c)) socket.destroy();
    });
    socket.on("error", () => undefined);
    socket.on("close", () => {
      for (const p of this.pending.values())
        p.reject(
          new HostError("closed", "the session host closed the connection"),
        );
      this.pending.clear();
      this.attachments.clear();
      this.emit("close");
    });
  }

  private onLine(line: string): void {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(line) as Record<string, unknown>;
    } catch {
      return;
    }
    if (typeof msg.ev === "string") {
      const ev = msg as unknown as HostEvent;
      const h = this.attachments.get(ev.aid);
      if (!h) return;
      if (ev.ev === "data") h.onData(Buffer.from(ev.data, "base64"));
      else if (ev.ev === "size") h.onSize?.(ev.cols, ev.rows);
      else if (ev.ev === "exit") {
        this.attachments.delete(ev.aid);
        h.onExit?.(ev.exitCode);
      }
      return;
    }
    const p = this.pending.get(msg.id as number);
    if (!p) return;
    this.pending.delete(msg.id as number);
    if (msg.ok) p.resolve(msg);
    else
      p.reject(
        new HostError(
          msg.code as HostErrorCode,
          String(msg.error ?? "refused"),
        ),
      );
  }

  request(
    op: string,
    body: Record<string, unknown> = {},
    timeoutMs?: number,
  ): Promise<Record<string, unknown>> {
    if (this.socket.destroyed)
      return Promise.reject(
        new HostError("closed", "not connected to the session host"),
      );
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const done =
        <T>(f: (v: T) => void) =>
        (v: T) => {
          if (timer) clearTimeout(timer);
          f(v);
        };
      this.pending.set(id, { resolve: done(resolve), reject: done(reject) });
      if (timeoutMs !== undefined)
        timer = setTimeout(() => {
          if (!this.pending.delete(id)) return;
          reject(
            new HostError(
              "timeout",
              `the terminal host did not answer within ${Math.round(timeoutMs / 100) / 10} s`,
            ),
          );
        }, timeoutMs);
      this.socket.write(frame({ v: PROTOCOL_VERSION, id, op, ...body }));
    });
  }

  private send(op: string, body: Record<string, unknown>): void {
    this.request(op, body).catch(() => undefined);
  }

  async access(): Promise<{
    exe: string;
    fullDiskAccess: boolean | null;
  } | null> {
    try {
      const r = await this.request("access");
      return {
        exe: String(r.exe ?? ""),
        fullDiskAccess:
          typeof r.fullDiskAccess === "boolean" ? r.fullDiskAccess : null,
      };
    } catch (e) {
      if (e instanceof HostError && e.code === "bad-request") return null;
      throw e;
    }
  }

  async ptys(): Promise<{ open: number | null } | null> {
    try {
      const r = await this.request("ptys");
      return {
        open:
          typeof r.open === "number" && Number.isInteger(r.open)
            ? r.open
            : null,
      };
    } catch (e) {
      if (e instanceof HostError && e.code === "bad-request") return null;
      throw e;
    }
  }

  async adopt(den: string): Promise<boolean> {
    try {
      await this.request("adopt", { den });
      this.hostDen = den;
      return true;
    } catch (e) {
      if (e instanceof HostError && e.code === "bad-request") return false;
      throw e;
    }
  }

  async hello(): Promise<void> {
    const r = await this.request("hello");
    this.hostPid = Number(r.pid);
    this.hostStartedAt = String(r.startedAt ?? "");
    this.hostLaunchd = typeof r.launchd === "string" ? r.launchd : null;
    this.hostDen =
      "den" in r ? (typeof r.den === "string" ? r.den : null) : undefined;
    this.hostCode =
      "code" in r ? (typeof r.code === "string" ? r.code : null) : undefined;
    this.hostNode = typeof r.node === "string" ? r.node : null;
    const p = r.pty as { path?: unknown; version?: unknown; id?: unknown };
    this.hostPty =
      p && typeof p === "object" && typeof p.path === "string"
        ? {
            path: p.path,
            version: typeof p.version === "string" ? p.version : null,
            id: typeof p.id === "string" ? p.id : null,
          }
        : null;
  }

  async start(
    spec: SessionSpec,
    opts: {
      limit?: number;
      pool?: SessionPool;
      project?: string;
      projectLimit?: number;
      keptEnv?: { name: string; credentialShaped: boolean }[];
      actor?: string;
      refusedEnv?: string[];
    } = {},
  ): Promise<SessionInfo> {
    const r = await this.request("start", {
      spec,
      ...(opts.limit !== undefined ? { limit: opts.limit } : {}),
      ...(opts.pool !== undefined ? { pool: opts.pool } : {}),
      ...(opts.project !== undefined ? { project: opts.project } : {}),
      ...(opts.projectLimit !== undefined
        ? { projectLimit: opts.projectLimit }
        : {}),
      ...(opts.keptEnv?.length || opts.refusedEnv?.length
        ? { actor: opts.actor ?? "unknown" }
        : {}),
      ...(opts.keptEnv?.length ? { keptEnv: opts.keptEnv } : {}),
      ...(opts.refusedEnv?.length ? { refusedEnv: opts.refusedEnv } : {}),
    });
    return r.info as SessionInfo;
  }

  async list(opts: { timeoutMs?: number } = {}): Promise<SessionInfo[]> {
    return (await this.request("list", {}, opts.timeoutMs))
      .sessions as SessionInfo[];
  }

  attach(
    id: string,
    handlers: AttachHandlers,
    opts: { replay?: number } = {},
  ): Attachment {
    const aid = `${process.pid}.${++aidSeq}`;
    this.attachments.set(aid, handlers);
    const ready = this.request("attach", {
      ref: id,
      aid,
      ...(opts.replay !== undefined ? { replay: opts.replay } : {}),
      ...(handlers.onSize ? { sizes: true } : {}),
    }).then(
      (r) => r.info as SessionInfo,
      (e: Error) => {
        this.attachments.delete(aid);
        throw e;
      },
    );
    return {
      ready,
      detach: () => {
        this.attachments.delete(aid);
        this.send("detach", { aid });
      },
    };
  }

  write(
    id: string,
    bytes: Uint8Array,
    o: { person?: true; writeId?: string } = {},
  ): void {
    this.send("write", {
      ref: id,
      data: Buffer.from(bytes).toString("base64"),
      ...(o.person ? { person: true } : {}),
      ...(o.writeId ? { writeId: o.writeId } : {}),
    });
  }

  resize(id: string, cols: number, rows: number): void {
    this.send("resize", { ref: id, cols, rows });
  }

  signal(id: string, signal: SessionSignal): void {
    this.send("signal", { ref: id, signal });
  }

  async kill(id: string, signal: SessionSignal): Promise<void> {
    await this.request("signal", { ref: id, signal });
  }

  async scrollback(id: string, max: number): Promise<Buffer> {
    const r = await this.request("scrollback", { ref: id, max });
    return Buffer.from(String(r.data ?? ""), "base64");
  }

  async forget(id: string): Promise<void> {
    await this.request("forget", { ref: id });
  }

  async shutdown(): Promise<void> {
    await this.request("shutdown");
  }

  close(): void {
    this.socket.end();
    this.socket.destroy();
  }
}

export function noHost(e: unknown): boolean {
  const code = (e as NodeJS.ErrnoException)?.code;
  return code === "ENOENT" || code === "ECONNREFUSED";
}

export function connectHost(socket: string): Promise<HostClient> {
  return new Promise((resolve, reject) => {
    const s = net.connect(socket);
    const fail = (e: Error) => reject(e);
    s.once("error", fail);
    s.once("connect", () => {
      s.off("error", fail);
      const c = new HostClient(s);
      c.hello().then(
        () => resolve(c),
        (e: Error) => {
          c.close();
          reject(e);
        },
      );
    });
  });
}

export interface HostStart {
  alive(): boolean;
  failed(): string | null;
}

export function hostStart(child: ChildProcess): HostStart {
  let alive = true;
  let why: string | null = null;
  child.once("error", (e) => {
    alive = false;
    why = e.message;
  });
  child.once("exit", (code, signal) => {
    alive = false;
    if (code !== 0) why = signal ? `signal ${signal}` : `exit code ${code}`;
  });
  return { alive: () => alive, failed: () => why };
}

export class HostStartError extends Error {
  constructor(
    message: string,
    readonly why: { died: string } | { waitedMs: number },
  ) {
    super(message);
    this.name = "HostStartError";
  }
}

export interface EnsureHostOptions {
  socket: string;
  spawnHost: () => HostStart | void;
  logHint?: string;
}

const START_WAIT_MS = 15_000;
const ALIVE_WAIT_MS = 60_000;

export async function ensureHost(o: EnsureHostOptions): Promise<HostClient> {
  try {
    return await connectHost(o.socket);
  } catch (e) {
    if (!noHost(e)) throw e;
  }
  const see = o.logHint ? `: see ${o.logHint}` : "";
  const started = Date.now();
  const start = o.spawnHost();
  for (;;) {
    await new Promise((r) => setTimeout(r, 50));
    const failed = start?.failed();
    const waitMs = start?.alive() ? ALIVE_WAIT_MS : START_WAIT_MS;
    try {
      return await connectHost(o.socket);
    } catch (e) {
      if (!noHost(e)) throw e;
      if (failed)
        throw new HostStartError(
          `the terminal host stopped while starting (${failed})${see}`,
          { died: failed },
        );
      if (Date.now() - started > waitMs)
        throw new HostStartError(
          `the terminal host did not start within ${waitMs / 1000}s${see}`,
          { waitedMs: waitMs },
        );
    }
  }
}
