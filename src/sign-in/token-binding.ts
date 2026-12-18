import type * as http from "http";
import type { Socket } from "net";
import {
  hostAllowed,
  isLoopbackAddress,
  type GuardContext,
} from "./request-guard.js";
import { EDGE_PROOF_HEADER } from "../edge/proof.js";
import {
  descendsFrom,
  loopbackPeerFind,
  parentLine,
  type LookupMiss,
} from "./peer-process.js";
import { ACTOR_TOKEN_PREFIX } from "./actor-token.js";
import { PERSON_TOKEN_PREFIX } from "./web-secret.js";
import {
  IN_A_SESSION,
  IN_DEN,
  NOT_CHECKED,
  NOT_LOOPBACK,
} from "./person-here.js";

export type TokenCaller = "ok" | "elsewhere" | "unknown";

export type PeerMiss = LookupMiss | "waiting" | "gone";

type PeerAnswer = number | null | { miss: LookupMiss; lines?: number[][] };

export interface BindingDeps {
  peer?: (port: number, to: number) => PeerAnswer | Promise<PeerAnswer>;
  descends?: (pid: number, root: number) => boolean;
}

interface Peer {
  pid?: number | null;
  line?: number[];
  miss?: LookupMiss;
  gone?: boolean;
  several?: number[][];
  again?: () => Promise<void>;
  done: Promise<void>;
}

const PEERS = new WeakMap<Socket, Peer>();

export function watchPeer(sock: Socket, d: BindingDeps = {}): void {
  if (!sock || PEERS.has(sock) || !isLoopbackAddress(sock.remoteAddress))
    return;
  const from = sock.remotePort ?? 0;
  const to = sock.localPort ?? 0;
  const peer: Peer = { done: Promise.resolve() };
  PEERS.set(sock, peer);
  const gone = () => {
    peer.gone = true;
  };
  sock.once?.("end", gone);
  sock.once?.("close", gone);
  const answer = (v: PeerAnswer) => {
    if (typeof v === "number") peer.pid = v;
    else {
      peer.pid = null;
      peer.miss = v?.miss ?? "none";
      if (v?.miss === "several" && Array.isArray(v.lines) && v.lines.length)
        peer.several = v.lines;
    }
  };
  const once = async (): Promise<PeerAnswer> => {
    if (d.peer) {
      try {
        return await d.peer(from, to);
      } catch {
        return { miss: "failed" };
      }
    }
    try {
      const f = await loopbackPeerFind(from, to);
      if ("line" in f) {
        peer.line = f.line;
        return f.line[0];
      }
      return f;
    } catch {
      return { miss: "failed" };
    }
  };
  peer.again = async () => answer(await once());
  if (d.peer) {
    let v: PeerAnswer | Promise<PeerAnswer>;
    try {
      v = d.peer(from, to);
    } catch {
      v = { miss: "failed" };
    }
    if (v instanceof Promise)
      peer.done = v.then(answer, () => answer({ miss: "failed" }));
    else answer(v);
    return;
  }
  peer.done = once().then(answer, () => answer({ miss: "failed" }));
}

export function callerMiss(req: http.IncomingMessage): PeerMiss | null {
  const sock = req.socket;
  if (!sock || !isLoopbackAddress(sock.remoteAddress)) return null;
  const peer = PEERS.get(sock);
  if (!peer) return null;
  if (typeof peer.pid === "number") return null;
  const closed = peer.gone === true || sock.destroyed || sock.readableEnded;
  if (closed && peer.miss !== "several") return "gone";
  return peer.pid === undefined ? "waiting" : (peer.miss ?? "none");
}

export async function peerSettled(
  req: http.IncomingMessage,
  waitMs: number,
  d: BindingDeps = {},
): Promise<void> {
  const sock = req.socket;
  if (!sock || !isLoopbackAddress(sock.remoteAddress)) return;
  watchPeer(sock, d);
  const peer = PEERS.get(sock);
  if (!peer || typeof peer.pid === "number") return;
  const until = Date.now() + Math.max(0, waitMs);
  const within = (p: Promise<void>, ms: number) => {
    let timer: NodeJS.Timeout | undefined;
    return Promise.race([
      p,
      new Promise<void>((r) => {
        timer = setTimeout(r, Math.max(0, ms));
        timer.unref?.();
      }),
    ]).finally(() => clearTimeout(timer));
  };
  if (peer.pid === undefined) await within(peer.done, until - Date.now());
  let pause = 50;
  while (
    peer.pid === null &&
    peer.miss === "none" &&
    peer.again &&
    !peer.gone &&
    Date.now() + pause < until
  ) {
    await new Promise<void>((r) => setTimeout(r, pause).unref?.());
    pause = Math.min(pause * 2, 1_000);
    peer.miss = undefined;
    peer.pid = undefined;
    await within(peer.again(), until - Date.now());
    if (peer.pid === undefined) {
      peer.pid = null;
      peer.miss = "none";
      break;
    }
  }
}

export function callerPid(
  req: http.IncomingMessage,
  d: BindingDeps = {},
): number | null {
  const sock = req.socket;
  if (!sock || !isLoopbackAddress(sock.remoteAddress)) return null;
  watchPeer(sock, d);
  return PEERS.get(sock)?.pid ?? null;
}

export function tokenCaller(
  req: http.IncomingMessage,
  root: number | null,
  d: BindingDeps = {},
): TokenCaller {
  if (!isLoopbackAddress(req.socket?.remoteAddress)) return "elsewhere";
  if (!root || root <= 1) return "unknown";
  const pid = callerPid(req, d);
  if (pid === null) return severalCaller(req, root, d);
  const line = PEERS.get(req.socket)?.line;
  if (line && !d.descends && line.includes(root)) return "ok";
  return (d.descends ?? descendsFrom)(pid, root) ? "ok" : "elsewhere";
}

function severalCaller(
  req: http.IncomingMessage,
  root: number,
  d: BindingDeps,
): TokenCaller {
  const lines = PEERS.get(req.socket)?.several;
  if (!lines || lines.length < 2) return "unknown";
  const inside = (l: number[]) =>
    l.length > 0 && (d.descends ? d.descends(l[0], root) : l.includes(root));
  return lines.every(inside) ? "ok" : "unknown";
}

export function agentPeerWait(
  req: http.IncomingMessage,
  binding: { on: boolean; waitMs: number },
): number | null {
  const auth = req.headers?.authorization;
  if (!auth) return null;
  const m = /^Bearer\s+(\S+)\s*$/i.exec(auth);
  if (!m) return null;
  if (m[1].startsWith(PERSON_TOKEN_PREFIX)) return binding.waitMs;
  if (!m[1].startsWith(ACTOR_TOKEN_PREFIX)) return null;
  return binding.on ? binding.waitMs : null;
}

export function personTokenPlace(o: {
  loopback: boolean;
  edgeProved: boolean;
  line: number[] | null;
  roots: number[] | null;
}): "ok" | "in_agent" | "unknown" {
  if (!o.loopback || o.edgeProved) return "ok";
  if (!o.line || o.line.length === 0 || !o.roots) return "unknown";
  return o.line.some((p) => o.roots!.includes(p)) ? "in_agent" : "ok";
}

const MISS_WORDS: Record<PeerMiss, string> = {
  timeout: "the lookup timed out",
  failed: "the lookup failed",
  none: "no matching connection",
  several: "more than one matching connection",
  waiting: "the lookup was still running",
  gone: "the caller had gone",
};

export function refusalDetail(o: {
  actor: string;
  from: Exclude<TokenCaller, "ok">;
  caller: number | null;
  root: number | null;
  method: string;
  path: string;
  why?: PeerMiss | null;
}): string {
  const where =
    o.from === "unknown"
      ? "a process Den couldn't place"
      : "outside the agent's own processes";
  const why = o.from === "unknown" && o.why ? `${MISS_WORDS[o.why]}; ` : "";
  return `${o.actor}'s token from ${where} (${why}pid ${o.caller ?? "?"}, agent pid ${o.root ?? "?"}): ${o.method} ${o.path}`;
}

export function refusalAction(o: Parameters<typeof refusalDetail>[0]) {
  const gone = o.why === "gone";
  return {
    verb: "agent-token",
    detail: refusalDetail(o),
    ...(gone ? {} : { outcome: "refused" as const }),
    reason: gone ? "token_caller_gone" : `token_${o.from}`,
    ...(o.from === "unknown" && o.why ? { code: o.why } : {}),
  };
}

export function callerLine(
  req: http.IncomingMessage,
  d: { line?: (pid: number) => number[] | null } = {},
): number[] | null {
  const pid = callerPid(req);
  if (pid === null) return null;
  const seen = PEERS.get(req.socket)?.line;
  if (!d.line && seen && seen[0] === pid && seen[seen.length - 1] === 1)
    return seen;
  return (d.line ?? ((p: number) => parentLine(p)))(pid);
}

export function personCallerRefusal(o: {
  loopback: boolean;
  forwarded?: boolean;
  line: number[] | null;
  roots: number[] | null;
  den?: number[] | null;
}): string | null {
  if (!o.loopback || o.forwarded) return NOT_LOOPBACK();
  if (!o.line || o.line.length === 0 || !o.roots) return NOT_CHECKED();
  if (o.line.some((p) => o.roots!.includes(p))) return IN_A_SESSION();
  if (o.den === null) return NOT_CHECKED();
  return o.line.some((p) => (o.den ?? []).includes(p)) ? IN_DEN() : null;
}

const FORWARD_HEADERS = [
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-proto",
  "x-real-ip",
  "forwarded",
  EDGE_PROOF_HEADER,
];

export function forwardedRequest(
  req: http.IncomingMessage,
  ctx: Pick<GuardContext, "port" | "loopbackNames" | "edgeHosts" | "lanHosts">,
): boolean {
  const h = req.headers ?? {};
  const host = Array.isArray(h.host) ? h.host[0] : h.host;
  if (hostAllowed(host, ctx) !== "loopback") return true;
  return FORWARD_HEADERS.some((k) => h[k] !== undefined);
}
