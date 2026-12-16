import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { writeFileAtomic } from "../shared/atomic-write.js";

export type ToolShape = Record<
  string,
  { params: string[]; required: string[] }
>;

const NAME = /^[A-Za-z0-9_.-]{1,64}$/;
const NOTE_MAX = 1500;

const names = (v: unknown): string[] =>
  Array.isArray(v)
    ? [
        ...new Set(
          v.filter((x): x is string => typeof x === "string" && NAME.test(x)),
        ),
      ].sort()
    : [];

export function toolShape(list: unknown): ToolShape {
  const out: ToolShape = {};
  if (!Array.isArray(list)) return out;
  for (const t of list.slice(0, 500)) {
    if (!t || typeof t !== "object") continue;
    const name = (t as { name?: unknown }).name;
    if (typeof name !== "string" || !NAME.test(name)) continue;
    const s = (t as { inputSchema?: unknown }).inputSchema;
    const props =
      s && typeof s === "object"
        ? (s as { properties?: unknown }).properties
        : undefined;
    const params = names(
      props && typeof props === "object" ? Object.keys(props) : [],
    );
    const required = names(
      s && typeof s === "object"
        ? (s as { required?: unknown }).required
        : undefined,
    ).filter((r) => params.includes(r));
    out[name] = { params, required };
  }
  return out;
}

export function toolsHash(s: ToolShape): string {
  const canon = Object.keys(s)
    .sort()
    .map((k) => [k, s[k].params, s[k].required]);
  return createHash("sha256")
    .update(JSON.stringify(canon))
    .digest("hex")
    .slice(0, 32);
}

export const NOTE_END = {
  loaded: "Your tool list has Hub's current tools now.",
} as const;

export function toolsChangeNote(was: ToolShape, now: ToolShape): string | null {
  const parts: string[] = [];
  for (const name of Object.keys(now).sort()) {
    const n = now[name];
    const w = was[name];
    if (!w) {
      parts.push(`new tool ${name}`);
      continue;
    }
    const bits: string[] = [];
    const added = n.params.filter((p) => !w.params.includes(p));
    if (added.length) bits.push(`new parameters ${added.join(", ")}`);
    const gone = w.params.filter((p) => !n.params.includes(p));
    if (gone.length) bits.push(`${gone.join(", ")} removed`);
    const optional = w.required.filter(
      (p) => n.params.includes(p) && !n.required.includes(p),
    );
    if (optional.length) bits.push(`${optional.join(", ")} no longer required`);
    const nowReq = n.required.filter(
      (p) => w.params.includes(p) && !w.required.includes(p),
    );
    if (nowReq.length) bits.push(`${nowReq.join(", ")} now required`);
    if (bits.length) parts.push(`${name}: ${bits.join("; ")}`);
  }
  for (const name of Object.keys(was).sort())
    if (!now[name]) parts.push(`${name} was removed`);
  if (!parts.length) return null;
  let list = parts.join("; ");
  if (list.length > NOTE_MAX) list = `${list.slice(0, NOTE_MAX)}…`;
  return `Hub's tools changed since this conversation started: ${list}. ${NOTE_END.loaded}`;
}

type FetchFn = typeof fetch;

async function rpcAnswer(res: Response, id: number): Promise<unknown> {
  const text = (await res.text()).slice(0, 4 * 1024 * 1024);
  const type = res.headers.get("content-type") ?? "";
  const bodies: string[] = [];
  if (type.includes("text/event-stream")) {
    for (const ev of text.split(/\r?\n\r?\n/)) {
      const data = ev
        .split(/\r?\n/)
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).replace(/^ /, ""))
        .join("\n");
      if (data) bodies.push(data);
    }
  } else bodies.push(text);
  for (const b of bodies) {
    let m: unknown;
    try {
      m = JSON.parse(b);
    } catch {
      continue;
    }
    for (const one of Array.isArray(m) ? m : [m]) {
      const o = one as { id?: unknown; result?: unknown; error?: unknown };
      if (o && o.id === id) {
        if (o.error) throw new Error("Hub's MCP answered an error");
        return o.result;
      }
    }
  }
  throw new Error("Hub's MCP gave no answer");
}

export async function fetchHubTools(
  mcpUrl: string,
  token: string,
  opts: { fetch?: FetchFn; timeoutMs?: number } = {},
): Promise<unknown[]> {
  const f = opts.fetch ?? fetch;
  let session: string | null = null;
  let version = "2025-06-18";
  let seq = 0;
  const post = async (method: string, params: unknown, notify = false) => {
    const id = ++seq;
    let res: Response;
    try {
      res = await f(mcpUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          ...(session ? { "Mcp-Session-Id": session } : {}),
          ...(seq > 1 ? { "Mcp-Protocol-Version": version } : {}),
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          method,
          ...(params === undefined ? {} : { params }),
          ...(notify ? {} : { id }),
        }),
        redirect: "error",
        signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
      });
    } catch (e) {
      throw new Error(
        `Hub could not be reached: ${(e as Error)?.message ?? e}`,
      );
    }
    session = res.headers.get("mcp-session-id") ?? session;
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      throw new Error(`Hub answered ${res.status}`);
    }
    if (notify) {
      await res.body?.cancel().catch(() => undefined);
      return undefined;
    }
    return rpcAnswer(res, id);
  };
  const init = (await post("initialize", {
    protocolVersion: version,
    capabilities: {},
    clientInfo: { name: "den-tools-check", version: "1" },
  })) as { protocolVersion?: unknown } | undefined;
  if (typeof init?.protocolVersion === "string") version = init.protocolVersion;
  await post("notifications/initialized", undefined, true);
  const tools: unknown[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 20; page++) {
    const r = (await post("tools/list", cursor ? { cursor } : {})) as
      | { tools?: unknown; nextCursor?: unknown }
      | undefined;
    if (Array.isArray(r?.tools)) tools.push(...r.tools);
    cursor = typeof r?.nextCursor === "string" ? r.nextCursor : undefined;
    if (!cursor) break;
  }
  return tools;
}

type AgentState = "missing" | "stopped" | "busy" | "idle";

export interface HubToolsWatchDeps {
  fetchTools(): Promise<unknown[] | null>;
  agents(): { id: string; conv: string | null; launchedAt: string }[];
  state(id: string): Promise<AgentState>;
  type(id: string, text: string): Promise<boolean>;
  reloadsInPlace(id: string): boolean;
  restart(id: string, needed: () => boolean): Promise<unknown>;
  missing?(id: string): boolean;
  loadedSince?(id: string, launchedAt: string): boolean;
  nowMs?(): number;
  restartOn?(id: string): boolean;
  file: string;
  log?: (line: string) => void;
}

interface Seen {
  conv: string;
  hash: string;
  tools: ToolShape;
  at?: string;
}

const UNKNOWN = "unknown";

const CONNECT_WAIT_MS = 30_000;

const STATE_V = 2;

const RESTART_RETRY_MS = 10 * 60_000;
const RESTART_MAX_TRIES = 3;

const atOrBefore = (at: string | undefined, than: string): boolean => {
  const a = at ? Date.parse(at) : NaN;
  const b = Date.parse(than);
  return Number.isFinite(a) && Number.isFinite(b) && a <= b;
};

interface Launch {
  at: string;
  hash?: string;
  known?: string;
}

const now = () => new Date().toISOString();

const isRecord = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === "object" && !Array.isArray(v);

export class HubToolsWatch {
  private live: { hash: string; tools: ToolShape } | null = null;
  private seen: Record<string, Seen> = {};
  private readonly launches = new Map<string, Launch>();
  private tried: Record<string, string> = {};
  private told: Record<string, string> = {};
  private retries: Record<string, { hash: string; n: number; at: number }> = {};
  private readonly running = new Map<string, Promise<void>>();
  private checking: Promise<void> | null = null;
  private lastSaid = "";
  private answered: boolean | null = null;

  constructor(private readonly d: HubToolsWatchDeps) {
    try {
      const raw = JSON.parse(fs.readFileSync(d.file, "utf8")) as {
        v?: unknown;
        agents?: Record<string, Seen>;
        launches?: Record<string, Launch>;
        tried?: Record<string, string>;
        told?: Record<string, string>;
        retries?: Record<string, { hash?: unknown; n?: unknown; at?: unknown }>;
      };
      if (isRecord(raw?.agents)) this.seen = raw.agents;
      if (raw?.v !== STATE_V) return;
      if (isRecord(raw?.launches))
        for (const [id, l] of Object.entries(raw.launches))
          if (isRecord(l) && typeof l.at === "string")
            this.launches.set(id, {
              at: l.at,
              ...(typeof l.hash === "string" ? { hash: l.hash } : {}),
              ...(typeof l.known === "string" ? { known: l.known } : {}),
            });
      if (isRecord(raw?.tried))
        for (const [id, h] of Object.entries(raw.tried))
          if (typeof h === "string") this.tried[id] = h;
      if (isRecord(raw?.told))
        for (const [id, h] of Object.entries(raw.told))
          if (typeof h === "string") this.told[id] = h;
      if (isRecord(raw?.retries))
        for (const [id, r] of Object.entries(raw.retries))
          if (
            isRecord(r) &&
            typeof r.hash === "string" &&
            typeof r.n === "number" &&
            typeof r.at === "number"
          )
            this.retries[id] = { hash: r.hash, n: r.n, at: r.at };
    } catch {
      /* empty */
    }
  }

  restarting(): string[] {
    return [...this.running.keys()];
  }

  async settled(): Promise<void> {
    await Promise.all([...this.running.values()]);
  }

  check(): Promise<void> {
    this.checking ??= (async () => {
      try {
        const list = await this.d.fetchTools();
        if (list === null) return;
        const tools = toolShape(list);
        this.live = { hash: toolsHash(tools), tools };
        this.answered = true;
        this.lastSaid = "";
      } catch (e) {
        this.answered = false;
        const why = `Hub's tools not checked: ${String((e as Error)?.message ?? e).slice(0, 200)}`;
        if (why !== this.lastSaid) this.d.log?.(why);
        this.lastSaid = why;
      }
    })().finally(() => (this.checking = null));
    return this.checking;
  }

  async pump(): Promise<void> {
    const agents = this.d.agents().filter((a) => a.conv);
    let dirty = false;
    const launched = agents.filter(
      (a) => this.launches.get(a.id)?.at !== a.launchedAt,
    );
    if (launched.length) {
      await this.check();
      for (const a of launched) {
        const prev = this.launches.get(a.id);
        const s = this.seen[a.id];
        const unchecked = this.answered === false;
        let hash = unchecked ? UNKNOWN : this.live?.hash;
        if (hash === UNKNOWN) delete this.tried[a.id];
        if (!prev && s?.conv === a.conv && !this.d.reloadsInPlace(a.id)) {
          if (atOrBefore(s.at, a.launchedAt)) hash = s.hash;
          else {
            hash = UNKNOWN;
            this.seen[a.id] = { ...s, hash: UNKNOWN };
          }
        }
        this.launches.set(a.id, {
          at: a.launchedAt,
          ...(hash ? { hash } : {}),
          ...(unchecked && hash === UNKNOWN && this.live
            ? { known: this.live.hash }
            : {}),
        });
      }
      dirty = true;
    }
    const live = this.live;
    if (!live) return;
    if (this.answered === false) {
      if (dirty) this.persist();
      return;
    }
    const ids = new Set(agents.map((a) => a.id));
    for (const id of new Set([
      ...Object.keys(this.seen),
      ...this.launches.keys(),
      ...Object.keys(this.tried),
      ...Object.keys(this.told),
      ...Object.keys(this.retries),
    ]))
      if (!ids.has(id)) {
        delete this.seen[id];
        delete this.tried[id];
        delete this.told[id];
        delete this.retries[id];
        this.launches.delete(id);
        dirty = true;
      }
    for (const a of agents) {
      let s = this.seen[a.id];
      let launch = this.launches.get(a.id);
      if (
        launch?.known === live.hash &&
        this.d.loadedSince?.(a.id, launch.at)
      ) {
        launch = { at: launch.at, hash: live.hash };
        this.launches.set(a.id, launch);
        dirty = true;
      }
      if (
        launch?.hash === UNKNOWN &&
        launch.known !== undefined &&
        !this.d.loadedSince?.(a.id, launch.at) &&
        (this.d.nowMs?.() ?? Date.now()) <
          Date.parse(launch.at) + CONNECT_WAIT_MS
      )
        continue;
      const loaded =
        this.d.reloadsInPlace(a.id) ||
        (launch?.hash ?? live.hash) === live.hash;
      if (!s || s.conv !== a.conv) {
        s = this.seen[a.id] = { conv: a.conv!, ...live, at: now() };
        dirty = true;
        if (loaded) continue;
      }
      if (this.running.has(a.id) || this.d.missing?.(a.id)) continue;
      if (s.hash === live.hash && loaded) continue;
      if (await this.settle(a, s, live, loaded)) dirty = true;
    }
    if (dirty) this.persist();
  }

  private async settle(
    a: { id: string; conv: string | null; launchedAt: string },
    s: Seen,
    live: { hash: string; tools: ToolShape },
    loaded: boolean,
  ): Promise<boolean> {
    const restartOn = this.d.restartOn?.(a.id) ?? true;
    const retry = this.retries[a.id];
    const retryDue =
      !!retry &&
      retry.hash === live.hash &&
      retry.n < RESTART_MAX_TRIES &&
      (this.d.nowMs?.() ?? Date.now()) - retry.at >= RESTART_RETRY_MS;
    if (!loaded && restartOn && (this.tried[a.id] !== live.hash || retryDue)) {
      if ((await this.d.state(a.id).catch(() => "busy")) !== "idle")
        return false;
      this.restartFor(a, live.hash);
      return false;
    }
    if (!loaded) {
      if (s.hash === live.hash) return false;
      this.seen[a.id] = { conv: a.conv!, ...live, at: now() };
      return true;
    }
    const note =
      toolsChangeNote(s.tools, live.tools) ??
      (s.hash === UNKNOWN
        ? `Hub's tools changed since this conversation started. ${NOTE_END.loaded}`
        : null);
    if (note && this.told[a.id] !== live.hash) {
      if ((await this.d.state(a.id).catch(() => "busy")) !== "idle")
        return false;
      this.told[a.id] = live.hash;
      this.persist();
      await this.d.type(a.id, note).catch(() => false);
      this.d.log?.(`agent ${a.id}: told Hub's tools changed`);
    }
    this.seen[a.id] = { conv: a.conv!, ...live, at: now() };
    return true;
  }

  private restartFor(
    a: { id: string; launchedAt: string },
    hash: string,
  ): void {
    const { id, launchedAt } = a;
    const known = this.launches.get(id)?.known;
    const needed = () =>
      !this.d.missing?.(id) &&
      this.d.agents().some((x) => x.id === id && x.launchedAt === launchedAt) &&
      !(known === hash && this.d.loadedSince?.(id, launchedAt));
    if (!needed()) return;
    this.d.log?.(`agent ${id}: restarting to load Hub's tools`);
    const p = (async () => {
      const count = () => {
        const r = this.retries[id];
        this.retries[id] = {
          hash,
          n: (r?.hash === hash ? r.n : 0) + 1,
          at: this.d.nowMs?.() ?? Date.now(),
        };
      };
      try {
        await this.d.restart(id, needed);
        this.tried[id] = hash;
        count();
      } catch (e) {
        const again = (e as { code?: unknown })?.code === "still_busy";
        if (!again) {
          this.tried[id] = hash;
          count();
        }
        this.d.log?.(
          `agent ${id}: not restarted for Hub's tools${again ? " yet (tried again later)" : ""}: ${String((e as Error)?.message ?? e).slice(0, 200)}`,
        );
      }
      this.persist();
    })().finally(() => this.running.delete(id));
    this.running.set(id, p);
  }

  private persist(): void {
    try {
      fs.mkdirSync(path.dirname(this.d.file), { recursive: true });
      writeFileAtomic(
        this.d.file,
        JSON.stringify({
          v: STATE_V,
          agents: this.seen,
          launches: Object.fromEntries(this.launches),
          tried: this.tried,
          told: this.told,
          retries: this.retries,
        }),
        { mode: 0o600 },
      );
    } catch (e) {
      this.d.log?.(
        `Hub's tools: state not saved: ${String((e as Error)?.message ?? e).slice(0, 200)}`,
      );
    }
  }
}
