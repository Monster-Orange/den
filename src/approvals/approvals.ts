import { laterOf } from "./held-later.js";
import { createHash, randomBytes, timingSafeEqual } from "crypto";
import * as fs from "fs";
import * as path from "path";
import type * as http from "http";
import {
  APPROVE_KEY_HEADER,
  approveKeyMatches,
} from "../sign-in/web-session.js";
import { CSRF_HEADER, type GuardResult } from "../sign-in/request-guard.js";
import { redactSecrets } from "../secrets/redact.js";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { coachAskOf, type CoachAsk } from "./coach-ask.js";
import { markDone } from "./held-start.js";
export { coachAskOf, type CoachAsk };

export function claimantIsPerson(actor: string | undefined): boolean {
  return typeof actor === "string" && actor.startsWith("person:");
}

export const APPROVAL_TICKET_HEADER = "x-den-approval-ticket";

export function newApprovalTicket(): { ticket: string; hash: string } {
  const ticket = randomBytes(24).toString("base64url");
  return { ticket, hash: ticketHash(ticket) };
}
function ticketHash(t: string): string {
  return createHash("sha256").update(t).digest("base64url");
}

export type ApproverCheck =
  | { ok: true; session: string }
  | {
      ok: false;
      code: "signin_to_approve" | "fixture_cannot_approve" | "agent_view";
      error: string;
    };

export function approverAllowed(
  req: http.IncomingMessage,
  guard: Extract<GuardResult, { ok: true }>,
  mode: "decide" | "read" = "decide",
): ApproverCheck {
  const method = (req.method ?? "GET").toUpperCase();
  const p = guard.principal;
  const csrf = req.headers[CSRF_HEADER];
  const methodOk =
    mode === "decide"
      ? method === "POST"
      : (method === "GET" || method === "HEAD") &&
        typeof csrf === "string" &&
        !!guard.session &&
        same(csrf, guard.session.csrf);
  const signedIn =
    methodOk &&
    guard.session &&
    p?.kind === "person-browser" &&
    p.session === guard.session.key &&
    req.headers.authorization === undefined;
  if (!signedIn || !guard.session)
    return {
      ok: false,
      code: "signin_to_approve",
      error:
        "Approving an agent's change needs a signed-in browser. Sign in on this page, then approve.",
    };
  if (p?.kind === "person-browser" && p.view)
    return {
      ok: false,
      code: "agent_view",
      error: "An agent's read-only view can't approve: that is a person's.",
    };
  if (p?.kind === "person-browser" && p.fixture)
    return {
      ok: false,
      code: "fixture_cannot_approve",
      error: "The fixture person can't approve: that is a person's.",
    };
  const given = req.headers[APPROVE_KEY_HEADER];
  if (
    !approveKeyMatches(
      guard.session.approveKeyHash,
      typeof given === "string" ? given : null,
    )
  )
    return {
      ok: false,
      code: "signin_to_approve",
      error:
        "This browser can't approve yet. Sign in again on this page, then approve.",
    };
  return { ok: true, session: guard.session.key };
}

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export const PERSON_GRANT_ROUTES: readonly string[] = [
  "/api/web/pair",
  "/api/web/owner/link",
  "/api/web/owner/unlink",
];

export type PersonGrantCheck =
  | { ok: true }
  | { ok: false; code: "signin_to_approve"; error: string };

export function personGrantAllowed(
  req: http.IncomingMessage,
  guard: Extract<GuardResult, { ok: true }>,
  cli: string,
): PersonGrantCheck {
  if (guard.principal?.kind === "person") return { ok: true };
  if (approverAllowed(req, guard).ok) return { ok: true };
  return {
    ok: false,
    code: "signin_to_approve",
    error: `This lets another browser in, so it needs you: sign in on this page first, or run \`${cli} web\` commands in your own terminal.`,
  };
}

export type ApprovalState =
  | "pending"
  | "running"
  | "done"
  | "denied"
  | "expired"
  | "withdrawn"
  | "lost";

export interface DetailKeyRec {
  key: string;
  vars?: Readonly<Record<string, string>>;
}

export interface Approval {
  id: string;
  actor: string;
  agent?: string;
  claimedAs?: string;
  action: string;
  args: Readonly<Record<string, unknown>>;
  summary: string;
  params?: Readonly<Record<string, string>>;
  details?: readonly string[];
  detailKeys?: readonly (DetailKeyRec | null)[];
  note?: string;
  ownMode?: readonly { agent: string; mode: string }[];
  choices?: readonly string[];
  coach?: CoachAsk;
  chosen?: Readonly<Record<string, true>>;
  requestedAt: number;
  expiresAt: number;
  state: ApprovalState;
  decidedBy?: string;
  decidedAt?: number;
  result?: unknown;
  endedBecause?: "actor_gone";
  ticketHash?: string;
  lostBecause?: string;
  interrupted?: true;
  unknown?: true;
  ended?: true;
  before?: readonly string[];
}

interface EndedRec {
  id: string;
  actor: string;
  agent?: string;
  action: string;
  state: ApprovalState;
  requestedAt: number;
  expiresAt: number;
  decidedAt: number;
  ok?: boolean;
  error?: string;
  lostBecause?: string;
  interrupted?: true;
  endedBecause?: "actor_gone";
  ticketHash?: string;
}

export type Decision = "allow" | "deny";

export type DecideResult =
  | { ok: true; approval: Approval; repeat?: true }
  | {
      ok: false;
      code: "not_found" | "already_decided" | "expired" | "actor_gone" | "lost";
      error: string;
    };

export type WithdrawResult =
  | { ok: true; approval: Approval }
  | {
      ok: false;
      code: "not_found" | "not_asker" | "already_decided" | "expired" | "lost";
      error: string;
    };

export interface AskedBy {
  id: string;
  agent?: string;
  decidedBy?: string;
}

export interface ApprovalQueueDeps {
  now?: () => number;
  ttlMs?: number | (() => number);
  file?: string;
  knownAction?: (action: string) => boolean;
  onLost?: (a: Approval | null, why: string) => void;
  onExpire?: (a: Approval) => void;
  actorLive?: (actor: string) => boolean;
  thereAtAsk?: (action: string) => readonly string[] | undefined;
  doneAlready?: (a: Approval) => unknown;
  run: (
    action: string,
    args: Readonly<Record<string, unknown>>,
    asked: AskedBy,
  ) => Promise<unknown>;
}

function frozenCopy(
  args: Record<string, unknown>,
): Readonly<Record<string, unknown>> {
  const copy = JSON.parse(JSON.stringify(args ?? {})) as Record<
    string,
    unknown
  >;
  const freeze = (o: unknown): void => {
    if (o && typeof o === "object") {
      Object.freeze(o);
      for (const v of Object.values(o)) freeze(v);
    }
  };
  freeze(copy);
  return copy;
}

export const MAX_PENDING_PER_ACTOR = 5;
const KEEP_SETTLED_MS = 60 * 60_000;
export const DEFAULT_HELD_WAIT_MS = 24 * 60 * 60_000;
const LOST_UNKNOWN_MS = 7 * 24 * 60 * 60_000;
const KEEP_ENDED_MS = 7 * 24 * 60 * 60_000;
const MAX_ENDED = 5000;
const ENDED_STATES: ReadonlySet<ApprovalState> = new Set<ApprovalState>([
  "done",
  "denied",
  "expired",
  "withdrawn",
  "lost",
]);

function endedOf(a: Approval): EndedRec {
  const r = a.result as { ok?: unknown; error?: unknown } | undefined;
  const failed =
    a.state === "done" && !!r && typeof r === "object" && r.ok === false;
  return {
    id: a.id,
    actor: a.actor,
    ...(a.agent ? { agent: a.agent } : {}),
    action: a.action,
    state: a.state,
    requestedAt: a.requestedAt,
    expiresAt: a.expiresAt,
    decidedAt: a.decidedAt ?? a.expiresAt,
    ...(a.state === "done" ? { ok: !failed } : {}),
    ...(failed && typeof r.error === "string"
      ? { error: redactSecrets(r.error).slice(0, 300) }
      : {}),
    ...(a.lostBecause
      ? { lostBecause: redactSecrets(a.lostBecause).slice(0, 300) }
      : {}),
    ...(a.interrupted ? { interrupted: true as const } : {}),
    ...(a.endedBecause ? { endedBecause: a.endedBecause } : {}),
    ...(a.ticketHash ? { ticketHash: a.ticketHash } : {}),
  };
}

function reviveEnded(raw: unknown): EndedRec | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const str = (k: string) =>
    typeof r[k] === "string" ? (r[k] as string) : undefined;
  const num = (k: string) =>
    typeof r[k] === "number" && Number.isFinite(r[k]) ? (r[k] as number) : NaN;
  const id = str("id");
  const actor = str("actor");
  const action = str("action");
  const state = r.state as ApprovalState;
  if (
    !id ||
    !ID_RE.test(id) ||
    !actor ||
    !action ||
    !ENDED_STATES.has(state) ||
    [num("requestedAt"), num("expiresAt"), num("decidedAt")].some((n) =>
      Number.isNaN(n),
    )
  )
    return null;
  const agent = str("agent");
  const error = str("error");
  const lostBecause = str("lostBecause");
  const ticketHash = str("ticketHash");
  return {
    id,
    actor,
    ...(agent ? { agent } : {}),
    action,
    state,
    requestedAt: num("requestedAt"),
    expiresAt: num("expiresAt"),
    decidedAt: num("decidedAt"),
    ...(typeof r.ok === "boolean" ? { ok: r.ok } : {}),
    ...(error ? { error } : {}),
    ...(lostBecause ? { lostBecause } : {}),
    ...(r.interrupted === true ? { interrupted: true as const } : {}),
    ...(r.endedBecause === "actor_gone"
      ? { endedBecause: "actor_gone" as const }
      : {}),
    ...(ticketHash ? { ticketHash } : {}),
  };
}

function approvalOfEnded(e: EndedRec): Approval {
  return {
    id: e.id,
    actor: e.actor,
    ...(e.agent ? { agent: e.agent } : {}),
    action: e.action,
    args: {},
    summary: "",
    requestedAt: e.requestedAt,
    expiresAt: e.expiresAt,
    decidedAt: e.decidedAt,
    state: e.state,
    ...(e.ok !== undefined
      ? { result: { ok: e.ok, ...(e.error ? { error: e.error } : {}) } }
      : {}),
    ...(e.lostBecause ? { lostBecause: e.lostBecause } : {}),
    ...(e.interrupted ? { interrupted: true as const } : {}),
    ...(e.endedBecause ? { endedBecause: e.endedBecause } : {}),
    ended: true,
  };
}

const KEPT_STATES: ReadonlySet<ApprovalState> = new Set<ApprovalState>([
  "pending",
  "running",
  "lost",
]);
const ID_RE = /^[A-Za-z0-9_-]{16}$/;

function revive(raw: unknown): Approval | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const str = (k: string) => (typeof r[k] === "string" ? (r[k] as string) : "");
  const num = (k: string) =>
    typeof r[k] === "number" && Number.isFinite(r[k]) ? (r[k] as number) : NaN;
  if (
    !ID_RE.test(str("id")) ||
    !str("actor") ||
    !str("action") ||
    !r.args ||
    typeof r.args !== "object" ||
    Array.isArray(r.args) ||
    Number.isNaN(num("requestedAt")) ||
    Number.isNaN(num("expiresAt")) ||
    !KEPT_STATES.has(r.state as ApprovalState)
  )
    return null;
  const rest = { ...r };
  delete rest.result;
  delete rest.coach;
  const a = { ...rest, summary: str("summary") } as unknown as Approval;
  a.args = frozenCopy(r.args as Record<string, unknown>);
  const coach = coachAskOf(r.coach);
  if (coach) a.coach = coach;
  return a;
}

function lostError(a: {
  lostBecause?: string;
  interrupted?: true;
}): string {
  const why = a.lostBecause ?? "Den could not bring it back";
  return a.interrupted
    ? `This request was lost at a restart (${why}).`
    : `This request was lost at a restart (${why}). Nothing ran. Ask the agent to try again.`;
}

export class ApprovalQueue {
  private readonly items = new Map<string, Approval>();
  private readonly deciding = new Map<
    string,
    { decision: Decision; done: Promise<DecideResult> }
  >();
  private readonly now: () => number;
  private lostUnknown: { at: number; why: string } | null = null;
  private readonly ended = new Map<string, EndedRec>();
  onDoneAlready?: (a: Approval) => void;
  onFinished?: (a: Approval) => void;

  constructor(private readonly deps: ApprovalQueueDeps) {
    this.now = deps.now ?? Date.now;
    this.load();
  }

  private ttlMs(): number {
    const t = this.deps.ttlMs;
    let v: unknown;
    try {
      v = typeof t === "function" ? t() : t;
    } catch {
      v = undefined;
    }
    return typeof v === "number" && Number.isFinite(v) && v > 0
      ? v
      : DEFAULT_HELD_WAIT_MS;
  }

  private markLost(a: Approval, why: string): void {
    if (a.state === "running") a.interrupted = true;
    a.state = "lost";
    a.lostBecause = why;
    a.decidedAt = this.now();
    this.tellLost(a, why);
  }

  private tellLost(a: Approval | null, why: string): void {
    try {
      this.deps.onLost?.(a ? { ...a } : null, why);
    } catch {
      /* empty */
    }
  }

  private load(): void {
    const file = this.deps.file;
    if (!file) return;
    let text: string;
    try {
      text = fs.readFileSync(file, "utf-8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException)?.code === "ENOENT") return;
      return this.loadFailed(
        file,
        `the file can't be read (${String((e as Error)?.message ?? e)})`,
      );
    }
    let doc: {
      items?: unknown;
      ended?: unknown;
      lostAt?: unknown;
      lostWhy?: unknown;
    };
    try {
      doc = JSON.parse(text) as typeof doc;
      if (!doc || typeof doc !== "object" || !Array.isArray(doc.items))
        throw new Error("no items list");
    } catch (e) {
      return this.loadFailed(
        file,
        `the file is broken (${String((e as Error)?.message ?? e)})`,
      );
    }
    if (
      typeof doc.lostAt === "number" &&
      this.now() - doc.lostAt < LOST_UNKNOWN_MS
    )
      this.lostUnknown = {
        at: doc.lostAt,
        why:
          typeof doc.lostWhy === "string" ? doc.lostWhy : "lost at a restart",
      };
    if (Array.isArray(doc.ended))
      for (const raw of doc.ended as unknown[]) {
        const e = reviveEnded(raw);
        if (e && this.now() - e.decidedAt < KEEP_ENDED_MS)
          this.ended.set(e.id, e);
      }
    let unusable = 0;
    for (const raw of doc.items as unknown[]) {
      const a = revive(raw);
      if (!a) {
        unusable++;
        continue;
      }
      this.items.set(a.id, a);
      if (a.state === "running")
        this.markLost(
          a,
          "Den restarted while it ran: whether it finished is unknown, and it may still be running. Look before you ask again.",
        );
      else if (
        a.state === "pending" &&
        this.deps.knownAction &&
        !this.deps.knownAction(a.action)
      )
        this.markLost(a, `this Den no longer has the action ${a.action}.`);
    }
    if (unusable) {
      const why = `${unusable} waiting request${unusable === 1 ? "" : "s"} in the queue file could not be read back after a restart. Ask again.`;
      this.lostUnknown = { at: this.now(), why };
      this.tellLost(null, why);
    }
    this.persist();
  }

  private loadFailed(file: string, detail: string): void {
    const why = `the held-write queue could not be read back after a restart: ${detail}. Requests that waited are lost; ask again.`;
    try {
      fs.renameSync(file, `${file}.corrupt-${this.now()}`);
    } catch {
      /* empty */
    }
    this.lostUnknown = { at: this.now(), why };
    this.tellLost(null, why);
    this.persist();
  }

  private persist(): void {
    const file = this.deps.file;
    if (!file) return;
    const items: Record<string, unknown>[] = [];
    const ended: EndedRec[] = [...this.ended.values()].filter(
      (e) => !e.actor.startsWith("den:"),
    );
    for (const a of this.items.values()) {
      if (a.actor.startsWith("den:")) continue;
      if (!KEPT_STATES.has(a.state)) {
        if (ENDED_STATES.has(a.state)) ended.push(endedOf(a));
        continue;
      }
      const rest: Record<string, unknown> = { ...a };
      delete rest.result;
      items.push(rest);
    }
    const doc = {
      version: 1,
      items,
      ...(ended.length ? { ended } : {}),
      ...(this.lostUnknown
        ? { lostAt: this.lostUnknown.at, lostWhy: this.lostUnknown.why }
        : {}),
    };
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      writeFileAtomic(file, JSON.stringify(doc), { mode: 0o600 });
    } catch {
      /* empty */
    }
  }

  request(r: {
    actor: string;
    agent?: string;
    claimedAs?: string;
    action: string;
    args: Record<string, unknown>;
    summary: string;
    params?: Record<string, string>;
    details?: string[];
    detailKeys?: (DetailKeyRec | null)[];
    note?: string;
    ownMode?: { agent: string; mode: string }[];
    choices?: string[];
    coach?: unknown;
    ticketHash?: string;
    ttlMs?: number;
  }): Approval {
    this.prune();
    let waiting = 0;
    for (const x of this.items.values())
      if (x.actor === r.actor && x.state === "pending") waiting++;
    if (waiting >= MAX_PENDING_PER_ACTOR)
      throw new Error(
        `This agent already has ${MAX_PENDING_PER_ACTOR} requests waiting for a person. Wait for those first.`,
      );
    const t = this.now();
    const before = this.deps.thereAtAsk?.(r.action);
    const a: Approval = {
      id: randomBytes(12).toString("base64url"),
      actor: r.actor,
      action: r.action,
      args: frozenCopy(r.args),
      summary: r.summary.slice(0, 300),
      ...(r.params
        ? {
            params: Object.freeze(
              Object.fromEntries(
                Object.entries(r.params).map(([k, v]) => [k, v.slice(0, 300)]),
              ),
            ),
          }
        : {}),
      ...(r.details
        ? {
            details: Object.freeze(
              r.details.slice(0, 80).map((l) => l.slice(0, 2000)),
            ),
          }
        : {}),
      ...(r.details && r.detailKeys?.length
        ? {
            detailKeys: Object.freeze(
              r.detailKeys.slice(0, 80).map((k) =>
                k && /^[a-z][a-zA-Z0-9_.]{0,63}$/.test(k.key)
                  ? Object.freeze({
                      key: k.key,
                      ...(k.vars
                        ? {
                            vars: Object.freeze(
                              Object.fromEntries(
                                Object.entries(k.vars)
                                  .slice(0, 8)
                                  .map(([n, v]) => [
                                    n.slice(0, 32),
                                    String(v).slice(0, 2000),
                                  ]),
                              ),
                            ),
                          }
                        : {}),
                    })
                  : null,
              ),
            ),
          }
        : {}),
      ...(r.agent ? { agent: r.agent.slice(0, 64) } : {}),
      ...(r.claimedAs && !r.agent && claimantIsPerson(r.actor)
        ? { claimedAs: r.claimedAs.slice(0, 80) }
        : {}),
      ...(r.note?.trim()
        ? { note: r.note.replace(/\s+/g, " ").trim().slice(0, 300) }
        : {}),
      ...(r.ownMode?.length
        ? {
            ownMode: Object.freeze(
              r.ownMode.slice(0, 200).map((o) =>
                Object.freeze({
                  agent: o.agent.slice(0, 64),
                  mode: o.mode.slice(0, 16),
                }),
              ),
            ),
          }
        : {}),
      ...(r.choices?.length
        ? { choices: Object.freeze(r.choices.slice(0, 8)) }
        : {}),
      ...(coachAskOf(r.coach) ? { coach: coachAskOf(r.coach) } : {}),
      ...(r.ticketHash ? { ticketHash: r.ticketHash } : {}),
      ...(before ? { before: Object.freeze([...before]) } : {}),
      requestedAt: t,
      expiresAt: t + (r.ttlMs ?? this.ttlMs()),
      state: "pending",
    };
    this.items.set(a.id, a);
    this.persist();
    return { ...a };
  }

  private settle(a: Approval): void {
    if (a.state === "pending" && this.now() >= a.expiresAt) {
      a.state = "expired";
      a.decidedAt = a.expiresAt;
      try {
        this.deps.onExpire?.({ ...a });
      } catch {
        /* empty */
      }
      this.persist();
    }
    if (a.state === "pending") this.settleDone(a);
  }

  private settleDone(a: Approval): void {
    if (!markDone(a, this.deps.doneAlready, this.now)) return;
    this.persist();
    try {
      this.onDoneAlready?.({ ...a });
    } catch {
      return;
    }
  }

  private prune(): void {
    const now = this.now();
    let dropped = false;
    for (const [id, a] of this.items) {
      this.settle(a);
      if (
        a.state !== "pending" &&
        a.state !== "running" &&
        a.decidedAt !== undefined &&
        now - a.decidedAt > KEEP_SETTLED_MS
      ) {
        this.items.delete(id);
        if (ENDED_STATES.has(a.state)) this.ended.set(id, endedOf(a));
        dropped = dropped || a.state === "lost";
      }
    }
    for (const [id, e] of this.ended)
      if (now - e.decidedAt >= KEEP_ENDED_MS) {
        this.ended.delete(id);
        dropped = true;
      }
    if (this.ended.size > MAX_ENDED) {
      const oldest = [...this.ended.values()]
        .sort((x, y) => x.decidedAt - y.decidedAt)
        .slice(0, this.ended.size - MAX_ENDED);
      for (const e of oldest) this.ended.delete(e.id);
      dropped = true;
    }
    if (this.lostUnknown && now - this.lostUnknown.at >= LOST_UNKNOWN_MS) {
      this.lostUnknown = null;
      dropped = true;
    }
    if (dropped) this.persist();
  }

  get(id: string): Approval | null {
    const a = this.items.get(id);
    const e = a ? undefined : this.ended.get(id);
    if (e) {
      if (this.now() - e.decidedAt >= KEEP_ENDED_MS) return null;
      return approvalOfEnded(e);
    }
    if (!a) {
      const l = this.lostUnknown;
      if (!l || !ID_RE.test(id) || this.now() - l.at >= LOST_UNKNOWN_MS)
        return null;
      return {
        id,
        actor: "",
        action: "",
        args: {},
        summary: "",
        requestedAt: l.at,
        expiresAt: l.at,
        decidedAt: l.at,
        state: "lost",
        lostBecause: l.why,
        unknown: true,
      };
    }
    this.settle(a);
    return { ...a };
  }

  ofActor(actor: string): Approval[] {
    this.prune();
    const out: Approval[] = [];
    for (const a of this.items.values()) {
      this.settle(a);
      if (a.actor === actor) out.push({ ...a });
    }
    return out;
  }

  ticketMatches(id: string, ticket: string | undefined): boolean {
    const h = (this.items.get(id) ?? this.ended.get(id))?.ticketHash;
    return !!h && typeof ticket === "string" && same(ticketHash(ticket), h);
  }

  waitingActors(): Set<string> {
    const out = new Set<string>();
    for (const a of this.pending()) out.add(a.actor);
    return out;
  }

  pending(): Approval[] {
    this.prune();
    const out: Approval[] = [];
    for (const a of this.items.values()) {
      this.settle(a);
      if (a.state === "pending") out.push({ ...a });
    }
    return out;
  }

  withdraw(id: string, actor: string): WithdrawResult {
    const a = this.items.get(id);
    if (!a) {
      const e = this.ended.get(id);
      if (e && e.actor !== actor)
        return {
          ok: false,
          code: "not_asker",
          error: "Only the one that asked may withdraw a request.",
        };
      if (e) return this.endedRefusal(e);
      return {
        ok: false,
        code: "not_found",
        error: "No such request (it may have ended at a restart).",
      };
    }
    if (a.actor !== actor)
      return {
        ok: false,
        code: "not_asker",
        error: "Only the one that asked may withdraw a request.",
      };
    this.settle(a);
    if (a.state === "expired")
      return {
        ok: false,
        code: "expired",
        error: "This request already waited too long; it has ended.",
      };
    if (a.state !== "pending" || this.deciding.has(id))
      return {
        ok: false,
        code: "already_decided",
        error: "This request was already decided.",
      };
    a.state = "withdrawn";
    a.decidedAt = this.now();
    this.persist();
    return { ok: true, approval: { ...a } };
  }

  async decide(
    id: string,
    decision: Decision,
    by: string,
    chosen: Record<string, true> = {},
  ): Promise<DecideResult> {
    const inFlight = this.deciding.get(id);
    if (inFlight && inFlight.decision === decision)
      return inFlight.done.then((r) => (r.ok ? { ...r, repeat: true } : r));
    const a0 = this.items.get(id);
    if (
      a0 &&
      !inFlight &&
      (((a0.state === "done" || a0.state === "running") &&
        decision === "allow") ||
        (a0.state === "denied" && decision === "deny")) &&
      a0.endedBecause === undefined
    )
      return { ok: true, approval: { ...a0 }, repeat: true };
    const done = this.decideOnce(id, decision, by, chosen);
    this.deciding.set(id, { decision, done });
    try {
      return await done;
    } finally {
      this.deciding.delete(id);
    }
  }

  private endedRefusal(e: EndedRec): {
    ok: false;
    code: "already_decided" | "expired" | "lost";
    error: string;
  } {
    const at = new Date(e.decidedAt).toISOString();
    if (e.state === "expired")
      return {
        ok: false,
        code: "expired",
        error: `This request waited too long; it ended at ${at}.`,
      };
    if (e.state === "lost")
      return {
        ok: false,
        code: "lost",
        error: lostError(e),
      };
    return {
      ok: false,
      code: "already_decided",
      error: `This request was already decided (${e.state} at ${at}).`,
    };
  }

  private async decideOnce(
    id: string,
    decision: Decision,
    by: string,
    chosen: Record<string, true>,
  ): Promise<DecideResult> {
    const a = this.items.get(id);
    if (!a) {
      const e = this.ended.get(id);
      if (e) return this.endedRefusal(e);
      return {
        ok: false,
        code: "not_found",
        error: "No such request (it may have ended at a restart).",
      };
    }
    this.settle(a);
    if (a.state === "expired")
      return {
        ok: false,
        code: "expired",
        error: "This request waited too long. Ask the agent to try again.",
      };
    if (a.state === "lost")
      return {
        ok: false,
        code: "lost",
        error: lostError(a),
      };
    if (a.state !== "pending")
      return {
        ok: false,
        code: "already_decided",
        error: "This request was already decided.",
      };
    a.decidedBy = by;
    a.decidedAt = this.now();
    if (decision === "deny") {
      a.state = "denied";
      this.persist();
      return { ok: true, approval: { ...a } };
    }
    if (this.deps.actorLive && !this.deps.actorLive(a.actor)) {
      a.state = "denied";
      a.endedBecause = "actor_gone";
      this.persist();
      return {
        ok: false,
        code: "actor_gone",
        error:
          "The agent that asked has been stopped since, so this won't run.",
      };
    }
    a.state = "running";
    this.persist();
    const on = Object.fromEntries(
      Object.keys(chosen)
        .filter((k) => a.choices?.includes(k))
        .map((k) => [k, true as const]),
    );
    if (Object.keys(on).length) a.chosen = Object.freeze(on);
    let out: unknown;
    try {
      out = await this.deps.run(
        a.action,
        { ...a.args, ...on },
        {
          id: a.id,
          ...(a.agent ? { agent: a.agent } : {}),
          decidedBy: by,
        },
      );
    } catch (e) {
      out = { ok: false, error: String((e as Error)?.message ?? e) };
    }
    const later = laterOf(out);
    if (later) this.follow(a, later);
    else this.finish(a, out);
    return { ok: true, approval: { ...a } };
  }

  private finish(a: Approval, result: unknown): void {
    a.result = result;
    a.state = "done";
    this.persist();
  }

  private follow(a: Approval, later: Promise<unknown>): void {
    void later
      .catch((e: Error) => ({ ok: false, error: String(e?.message ?? e) }))
      .then((result) => {
        this.finish(a, result);
        try {
          this.onFinished?.({ ...a });
        } catch {
          return;
        }
      });
  }
}
