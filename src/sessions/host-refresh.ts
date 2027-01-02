import * as fs from "fs";
import type { HostClient } from "./client.js";
import { fileIdentity, type PtyModuleInfo } from "./pty.js";
import { stableNode, versionedNode } from "../shared/stable-node.js";
import type { SessionInfo } from "./types.js";

export const HOST_RESTART_NOTE =
  "Den restarted while you were working; check your last step and carry on.";

export interface HostRuns {
  den: string | null | undefined;
  code?: string | null;
  pty: PtyModuleInfo | null;
  node?: string | null;
  launchd?: string | null;
}

export interface Installed {
  den: string | null;
  code: string | null;
  pty: PtyModuleInfo | null;
  node?: string | null;
}

export interface HostRestartNeed {
  restart: "code" | "module" | "node";
  why: string;
}

const real = (file: string): string => {
  try {
    return fs.realpathSync(file);
  } catch {
    return file;
  }
};

const short = (id: string | null | undefined): string =>
  id ? id.replace(/^sha256:/, "").slice(0, 12) : "unknown";

export function hostCheck(
  h: HostRuns,
  inst: Installed,
): HostRestartNeed | null {
  const code = (why: string): HostRestartNeed => ({ restart: "code", why });
  const mod = (why: string): HostRestartNeed => ({ restart: "module", why });
  const node = (why: string): HostRestartNeed => ({ restart: "node", why });
  if (h.den === undefined || h.code === undefined)
    return code(
      "the terminal host is from an older version that can't say what code it runs",
    );
  if (!h.code || !inst.code || h.code !== inst.code)
    return code(
      `the terminal host runs code ${short(h.code)}, ${short(inst.code)} is installed`,
    );
  if (h.node && inst.node) {
    if (!fs.existsSync(h.node))
      return node(`the terminal host runs node ${h.node}, which is gone`);
    const lands = !h.launchd || stableNode(h.node) !== h.node;
    if (lands && versionedNode(h.node) && real(h.node) !== real(inst.node))
      return node(
        `the terminal host runs node ${h.node}, ${inst.node} is installed`,
      );
  }
  if (!h.pty) return null;
  if (fileIdentity(h.pty.path) === null)
    return mod(
      `the terminal module the host loaded (${h.pty.path}) is no longer on disk`,
    );
  if (!inst.pty)
    return mod(
      `the terminal host loaded ${h.pty.path}, and no terminal module is installed now`,
    );
  if (real(h.pty.path) !== real(inst.pty.path))
    return mod(
      `the terminal host loaded ${h.pty.path}, ${inst.pty.path} is installed`,
    );
  if (h.pty.version !== inst.pty.version)
    return mod(
      `the terminal host loaded terminal module ${h.pty.version ?? "?"}, ${inst.pty.version ?? "?"} is installed`,
    );
  if (h.pty.id && inst.pty.id && h.pty.id !== inst.pty.id)
    return mod(
      `the terminal module at ${h.pty.path} was replaced after the host loaded it`,
    );
  return null;
}

export function hostStale(h: HostRuns, inst: Installed): string | null {
  return hostCheck(h, inst)?.why ?? null;
}

export function hostRuns(c: HostClient): HostRuns {
  return {
    den: c.hostDen,
    code: c.hostCode,
    pty: c.hostPty,
    node: c.hostNode,
    launchd: c.hostLaunchd,
  };
}

export async function stopHost(
  c: HostClient,
  socket: string,
  waitMs = 5000,
): Promise<{ pid: number; ended: number; live: SessionInfo[] }> {
  const pid = c.hostPid;
  const live = (await c.list().catch(() => [] as SessionInfo[])).filter(
    (s) => !s.exited,
  );
  const ended = live.length;
  const closed = new Promise<void>((r) => c.once("close", () => r()));
  await c.shutdown();
  const deadline = Date.now() + waitMs;
  await Promise.race([closed, new Promise((r) => setTimeout(r, waitMs))]);
  while (fs.existsSync(socket) && Date.now() < deadline)
    await new Promise((r) => setTimeout(r, 50));
  c.close();
  return { pid, ended, live };
}

export const SLOT_WAIT_MS = 2 * 60 * 60_000;

export interface RefreshDeps {
  connectExisting(): Promise<HostClient | null>;
  connect(): Promise<HostClient>;
  socket: string;
  installed(): Installed;
  running(): Promise<string[]>;
  busy(running: string[]): Promise<string[]>;
  agentsOf?(sessions: SessionInfo[]): Promise<string[]>;
  ended?(ids: readonly string[]): Promise<{ agent: string; why: string }[]>;
  checkMs?: number;
  waitMs: number;
  slotHolders?(running: string[]): string[];
  slotWaitMs?: number;
  onWait?(w: { why: string; waitMs: number }): void;
  pollMs?: number;
  resume(id: string, note: string | null): Promise<void>;
  reregister?: () => Promise<void>;
  cutNote?: string | null;
  log(line: string): void;
  idleOnly?: boolean;
}

export type RefreshResult =
  | { did: "none" }
  | { did: "current" }
  | { did: "kept"; from: string | null; to: string | null }
  | {
      did: "restarted";
      why: string;
      from: number;
      to: number;
      waitedMs: number;
      busy: string[];
      resumed: string[];
      failed: { agent: string; why: string }[];
      terminals: number;
    }
  | { did: "failed"; why: string }
  | { did: "held"; busy: string[] };

async function reregisterLoginItem(d: RefreshDeps): Promise<void> {
  if (!d.reregister) return;
  try {
    await d.reregister();
  } catch (e) {
    d.log(
      `terminal host: login item not re-registered: ${(e as Error).message}`,
    );
  }
}

async function waitForAgents(
  d: RefreshDeps,
): Promise<{ running: string[]; busy: string[]; waitedMs: number }> {
  const started = Date.now();
  let running = await d.running().catch(() => [] as string[]);
  let busy = await d.busy(running).catch(() => running);
  const slotMs = d.waitMs + (d.slotWaitMs ?? SLOT_WAIT_MS);
  const inSlot = (): string[] => {
    try {
      return d.slotHolders?.(running) ?? [];
    } catch {
      return [];
    }
  };
  let saidSlot = false;
  for (;;) {
    const spent = Date.now() - started;
    const slot = spent < slotMs ? inSlot() : [];
    if (!slot.length && !(busy.length && spent < d.waitMs)) break;
    if (slot.length && spent >= d.waitMs && !saidSlot) {
      saidSlot = true;
      d.log(
        `terminal host: ${slot.join(", ")} runs a test that holds a slot: the restart waits for it, at most ${Math.round(slotMs / 60_000)} min`,
      );
    }
    const until = (spent < d.waitMs ? d.waitMs : slotMs) - spent;
    await new Promise((r) => setTimeout(r, Math.min(d.pollMs ?? 5000, until)));
    running = await d.running().catch(() => running);
    busy = await d.busy(running).catch(() => running);
  }
  return { running, busy, waitedMs: Date.now() - started };
}

export async function refreshSessionHost(
  d: RefreshDeps,
): Promise<RefreshResult> {
  let c: HostClient | null;
  try {
    c = await d.connectExisting();
  } catch (e) {
    c = null;
    d.log(`terminal host: no answer to hello: ${(e as Error).message}`);
  }
  if (!c) return { did: "none" };
  const runs = hostRuns(c);
  const inst = d.installed();
  const need = hostCheck(runs, inst);
  if (!need) {
    if (!inst.den || runs.den === inst.den) {
      c.close();
      return { did: "current" };
    }
    try {
      await c.adopt(inst.den);
    } catch (e) {
      d.log(
        `terminal host: kept, but it didn't take the new version: ${(e as Error).message}`,
      );
    } finally {
      c.close();
    }
    return { did: "kept", from: runs.den ?? null, to: inst.den };
  }
  c.close();
  const why = need.why;
  if (d.idleOnly) {
    const ids = await d.running().catch(() => null);
    const now = ids ? await d.busy(ids).catch(() => null) : null;
    if (!now || now.length) {
      d.log(
        `terminal host: ${why}: not restarted, ${now ? `agents mid-turn: ${now.join(", ")}` : "agents' turns unknown"}; the person decides`,
      );
      return { did: "held", busy: now ?? [] };
    }
  }
  d.log(`terminal host: ${why}: it restarts once no agent is mid-turn`);
  try {
    d.onWait?.({ why, waitMs: d.waitMs });
  } catch {
    /* empty */
  }

  const waited = await waitForAgents(d);
  const { busy, waitedMs } = waited;
  if (busy.length)
    d.log(
      `terminal host: agents still mid-turn or running a background job they started after ${Math.round(waitedMs / 1000)} s (sessions.host_restart_wait_seconds): ${busy.join(", ")}; restarting anyway`,
    );

  let stopped: { pid: number; ended: number; live: SessionInfo[] } = {
    pid: 0,
    ended: 0,
    live: [],
  };
  let to = 0;
  const running = [...waited.running];
  const add = (ids: readonly string[]) => {
    for (const id of ids) if (!running.includes(id)) running.push(id);
  };
  add(await d.running().catch(() => [] as string[]));
  try {
    const now = await d.connectExisting();
    if (!now) return { did: "failed", why: "the terminal host went away" };
    stopped = await stopHost(now, d.socket);
    if (d.agentsOf)
      add(await d.agentsOf(stopped.live).catch(() => [] as string[]));
    await reregisterLoginItem(d);
    const back = await d.connect();
    to = back.hostPid;
    const after = hostStale(hostRuns(back), d.installed());
    back.close();
    if (after)
      return {
        did: "failed",
        why: `the terminal host came back still not current: ${after}`,
      };
  } catch (e) {
    return {
      did: "failed",
      why: `the terminal host didn't restart: ${(e as Error).message}`,
    };
  }
  const resumed: string[] = [];
  const failed: { agent: string; why: string }[] = [];
  const note = d.cutNote === undefined ? HOST_RESTART_NOTE : d.cutNote;
  const cut = new Set(busy);
  for (const id of running)
    try {
      await d.resume(id, note && cut.has(id) ? note : null);
      resumed.push(id);
    } catch (e) {
      failed.push({ agent: id, why: (e as Error).message });
    }
  if (d.ended && d.checkMs && resumed.length) {
    await new Promise((r) => setTimeout(r, d.checkMs));
    const gone = await d.ended([...resumed]).catch(() => []);
    for (const g of gone) {
      const i = resumed.indexOf(g.agent);
      if (i < 0) continue;
      resumed.splice(i, 1);
      failed.push(g);
    }
  }
  return {
    did: "restarted",
    why,
    from: stopped.pid,
    to,
    waitedMs,
    busy,
    resumed,
    failed,
    terminals: Math.max(0, stopped.ended - running.length),
  };
}
