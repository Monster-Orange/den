import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { type Delivery } from "../../hub-link/hub-delivery.js";
import { sendFinish } from "./send-finish.js";
import { GITHUB_WATCH_LIMITS, type GithubWatchSettings } from "./settings.js";
import type { GhGet, GhResponse } from "./gh-http.js";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import { isRepoName } from "../../projects/repo-name.js";

export interface GithubWatchDeps {
  get: GhGet;
  settings: () => GithubWatchSettings;
  relay: (dv: Delivery) => Promise<boolean>;
  landed?: (id: string) => boolean;
  now?: () => number;
  file?: string;
  statusFile?: string;
  log?: (line: string) => void;
}

export interface WatchAsk {
  agent: string;
  project: string;
  repo: string;
  pr?: number;
  run?: number;
  allowedRepos: readonly string[];
}

export interface CheckCounts {
  pass: number;
  fail: number;
  skip: number;
  pending: number;
  cancel?: number;
}

export interface WatchView {
  id: string;
  repo: string;
  pr?: number;
  run?: number;
  head: string | null;
  state: "waiting" | "running" | "paused" | "done" | "queued";
  note: string;
  checks?: CheckCounts;
  failed?: { name: string; url: string }[];
  delivered: boolean;
  createdAt: string;
}

export type CreateResult =
  | { ok: true; watch: WatchView; intervalSeconds: number }
  | {
      ok: false;
      code: "bad_request" | "scope" | "too_many" | "budget_low" | "not_found";
      error: string;
      watch?: undefined;
    };

export interface WatchStatus {
  at: string;
  remaining: number | null;
  limit: number | null;
  resetAt: string | null;
  active: number;
  queued?: number;
  cap?: number;
  oldestAt?: string | null;
  intervalSeconds: number;
  pausedUntil: string | null;
  pausedWhy: PauseWhy | null;
}

type PauseWhy = "budget" | "retry" | "secondary";
type Phase = "waiting" | "running" | "ready" | "done";

export interface Watch {
  id: string;
  agent: string;
  project: string;
  repo: string;
  kind: "pr" | "run";
  number: number;
  head?: string;
  suite?: number;
  createdAt: number;
  phase: Phase;
  note: string;
  print: string;
  checks?: CheckCounts;
  failed?: { name: string; url: string }[];
  checkedAt?: number;
  offPage?: boolean;
  doneAt?: number;
  text?: string;
  delivered?: boolean;
  taken?: boolean;
  deliveredAt?: number;
  undeliveredWhy?: string;
  queued?: boolean;
  startedAt?: number;
  progressAt?: number;
  changedAt?: number;
  resolvedAt?: number;
  headCheck?: "due" | "done";
  suites?: Record<string, number>;
  suitesDue?: number[];
  suitesAsked?: number[];
  dropSuites?: number[];
  underway?: boolean;
  allQueued?: boolean;
  attempt?: number;
  conclusion?: string;
}

interface Call {
  path: string;
  kind: "resolve" | "list" | "checks" | "jobs" | "headRuns" | "runList";
  watch?: Watch;
  head?: string;
}

const NO_CHECKS_MS = 30 * 60_000;
const SECONDARY_WAIT_MS = 60_000;
const DONE_KEEP_MS = 60 * 60_000;
const PR_RECHECK_MS = 10 * 60_000;
const CAP_CEILING = GITHUB_WATCH_LIMITS.watches_max.max;
const QUEUE_MAX = CAP_CEILING;
const MAX_PAGES = 10;
const RUNS_LOOKBACK_MS = 24 * 3600_000;
const RUNS_PAGE = 100;
const RUN_LOOKS_MAX = 4;
const RUN_JOBS_MAX = 8;

const PASS = new Set(["success"]);
const PR_EVENTS = new Set([
  "pull_request",
  "pull_request_target",
  "merge_group",
]);

function forAnotherPr(r: Record<string, unknown>, pr: number): boolean {
  const prs = Array.isArray(r.pull_requests) ? r.pull_requests : [];
  return prs.length > 0 && !prs.some((p) => isObj(p) && asNum(p.number) === pr);
}

function runNewer(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
): boolean {
  const ta = Date.parse(asStr(a.created_at));
  const tb = Date.parse(asStr(b.created_at));
  if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta > tb;
  return (asNum(a.id) ?? 0) > (asNum(b.id) ?? 0);
}
const QUEUED = new Set(["queued", "waiting", "pending", "requested"]);
const SKIP = new Set(["skipped", "neutral"]);
const CANCEL = new Set(["cancelled"]);

const iso = (ms: number) => new Date(ms).toISOString();
const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const asNum = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined;
const asStr = (v: unknown): string =>
  typeof v === "string" ? v : v === null || v === undefined ? "" : String(v);

export class GithubWatcher {
  watches: Watch[] = [];
  private interval: number;
  private next = 0;
  private remaining: number | null = null;
  private limit: number | null = null;
  private resetAt: number | null = null;
  private pause: { until: number; why: PauseWhy } | null = null;
  private lastChecks = new Set<string>();
  private lastResolve = new Set<string>();
  private lastRun = new Set<string>();
  private readonly now: () => number;

  constructor(private readonly d: GithubWatchDeps) {
    this.now = d.now ?? Date.now;
    this.interval = d.settings().intervalSeconds;
    this.load();
  }

  get intervalSeconds(): number {
    return this.interval;
  }

  get nextAt(): number {
    return this.next;
  }

  async create(a: WatchAsk): Promise<CreateResult> {
    const s = this.d.settings();
    const now = this.now();
    const bad = (error: string): CreateResult => ({
      ok: false,
      code: "bad_request",
      error,
    });
    const isNum = (v: unknown) =>
      typeof v === "number" && Number.isSafeInteger(v) && v > 0;
    if (!isRepoName(a.repo)) return bad("repo: a GitHub repo, owner/name");
    if (isNum(a.pr) === isNum(a.run))
      return bad(
        "give pr (a pull request's number) or run (a workflow run's id), one of them",
      );
    const allowed = a.allowedRepos.find(
      (r) => r.toLowerCase() === a.repo.toLowerCase(),
    );
    if (!allowed)
      return {
        ok: false,
        code: "scope",
        error: `${a.repo} isn't a repo of your project; you watch your project's repos only (${a.allowedRepos.join(", ") || "none"}).`,
      };
    const kind: Watch["kind"] = isNum(a.pr) ? "pr" : "run";
    const number = (kind === "pr" ? a.pr : a.run) as number;
    const same = this.watches.find(
      (w) =>
        w.agent === a.agent &&
        w.repo.toLowerCase() === allowed.toLowerCase() &&
        w.kind === kind &&
        w.number === number &&
        w.phase !== "done",
    );
    let moved: GhResponse | null = null;
    let movedTo = "";
    if (same?.kind === "pr" && same.head && !this.paused(now)) {
      const r = await this.d.get(this.resolvePath(same));
      if (!this.noteRate(r, now) && r.status === 200) {
        const sha =
          isObj(r.body) && isObj(r.body.head) ? asStr(r.body.head.sha) : "";
        if (/^[0-9a-f]{7,64}$/i.test(sha) && sha !== same.head) {
          moved = r;
          movedTo = sha;
        }
      }
    }
    if (same && !moved)
      return {
        ok: true,
        watch: this.view(same),
        intervalSeconds: this.interval,
      };
    const movedNote = `The pull request's head moved to ${movedTo.slice(0, 7)}.`;
    const ended = moved
      ? ` Your watch ${same!.id} on head ${same!.head!.slice(0, 7)} ended: ${movedNote}`
      : "";
    if (moved) {
      this.finish(same!, now, { note: movedNote, text: "" });
      same!.delivered = true;
    }
    const replaced = (w: Watch) => {
      if (moved)
        same!.note = `Replaced by watch ${w.id} on head ${movedTo.slice(0, 7)}.`;
    };
    const low = this.budgetLow(now, s);
    if (low)
      return {
        ok: false,
        code: "budget_low",
        error: `GitHub's API budget is low: ${this.remaining} calls left this hour, under Den's floor of ${s.budgetFloor} (github.api_budget_floor). Den watches nothing new until GitHub's reset at ${iso(low)}. Ask again after it; don't poll GitHub yourself meanwhile.${ended}`,
      };
    const open = this.open();
    const cap = this.cap(now, s);
    if (open.length >= cap) {
      const queued = this.watches.filter((w) => w.queued).length;
      if (queued >= QUEUE_MAX)
        return {
          ok: false,
          code: "too_many",
          error: `Den watches at most ${cap} at once now (github.watches_max, raised by GitHub's budget), and ${open.length} are open (${this.openCounts(open)}), with ${queued} more queued. Cancel one you no longer need with github_watch_cancel, or ask again later.${ended}`,
        };
      const q: Watch = {
        id: `gw-${crypto.randomBytes(4).toString("hex")}`,
        agent: a.agent,
        project: a.project,
        repo: allowed,
        kind,
        number,
        createdAt: now,
        phase: "waiting",
        note: "",
        print: "",
        queued: true,
      };
      replaced(q);
      this.watches.push(q);
      this.save();
      this.writeStatus(now);
      return { ok: true, watch: this.view(q), intervalSeconds: this.interval };
    }
    const w: Watch = {
      id: `gw-${crypto.randomBytes(4).toString("hex")}`,
      agent: a.agent,
      project: a.project,
      repo: allowed,
      kind,
      number,
      createdAt: now,
      phase: "waiting",
      note: "Den looks at it on its next round.",
      print: "",
      startedAt: now,
      progressAt: now,
    };
    if (moved) {
      this.applyResolve(w, moved.body);
      replaced(w);
    } else if (!this.paused(now)) {
      const r = await this.d.get(this.resolvePath(w));
      const limited = this.noteRate(r, now);
      if (!limited) {
        if (r.status === 404)
          return {
            ok: false,
            code: "not_found",
            error: `GitHub has no ${kind === "pr" ? `pull request ${number}` : `workflow run ${number}`} in ${allowed}, or Den's GitHub sign-in can't see it.`,
          };
        if (r.status === 200) {
          this.applyResolve(w, r.body);
          w.resolvedAt = now;
        } else
          w.note = `GitHub didn't answer (${this.why(r)}); Den tries again on its next round.`;
      }
    }
    this.watches.push(w);
    this.interval = s.intervalSeconds;
    this.next = Math.min(this.next, now + this.interval * 1000);
    this.save();
    this.writeStatus(now);
    return { ok: true, watch: this.view(w), intervalSeconds: this.interval };
  }

  list(agent: string): WatchView[] {
    this.prune(this.now());
    return this.watches
      .filter((w) => w.agent === agent)
      .map((w) => this.view(w));
  }

  cancel(
    agent: string,
    id: string,
  ): { ok: true; id: string } | { ok: false; error: string } {
    const i = this.watches.findIndex((w) => w.id === id && w.agent === agent);
    if (i < 0)
      return {
        ok: false,
        error: `no watch ${id} of yours; github_watch_list lists them.`,
      };
    this.watches.splice(i, 1);
    this.d.log?.(`github watch ${id} ended: cancelled`);
    this.promote(this.now());
    this.save();
    this.writeStatus(this.now());
    return { ok: true, id };
  }

  status(): WatchStatus {
    const now = this.now();
    const p = this.paused(now);
    return {
      at: iso(now),
      remaining: this.remaining,
      limit: this.limit,
      resetAt: this.resetAt === null ? null : iso(this.resetAt),
      active: this.open().length,
      queued: this.watches.filter((w) => w.queued).length,
      cap: this.cap(now, this.d.settings()),
      oldestAt: this.oldest(),
      intervalSeconds: this.interval,
      pausedUntil: p ? iso(p.until) : null,
      pausedWhy: p ? p.why : null,
    };
  }

  async tick(): Promise<void> {
    const now = this.now();
    this.prune(now);
    this.promote(now);
    if (
      !this.watches.some((w) => w.phase !== "done") &&
      !this.rerunWatches(now).length
    )
      return;
    if (this.paused(now)) return this.writeStatus(now);
    if (this.pause)
      for (const w of this.open()) w.progressAt = w.changedAt = now;
    this.pause = null;
    if (now < this.next) return;
    const s = this.d.settings();
    let changed = false;
    let limited = false;
    for (const w of this.open())
      if (now - this.since(w) >= s.maxOpenHours * 3600_000) {
        this.finish(w, now, {
          note: `Open ${s.maxOpenHours} hours (github.watch_max_open_hours); Den stopped watching it.`,
          text: `Den: GitHub watch ${w.id} ended: ${this.what(w)} was open ${s.maxOpenHours} hours, the most Den watches one (last: ${w.note}). Watch it again if you still need it.`,
        });
        changed = true;
      }
    const stale = this.stale(s);
    for (const w of this.open()) {
      const ended =
        now - this.progressed(w) >= stale.ms
          ? `no progress for ${stale.minutes} minutes (${stale.why})`
          : now - this.changed(w) >= 4 * stale.ms
            ? `checks still running, but nothing changed for ${4 * stale.minutes} minutes (4 x ${stale.why})`
            : null;
      if (!ended) continue;
      this.finish(w, now, {
        note: `${ended[0].toUpperCase()}${ended.slice(1)}; Den stopped watching it.`,
        text: `Den: GitHub watch ${w.id} ended: ${this.what(w)}: ${ended} (last: ${w.note}). Watch it again if you still need it.`,
      });
      changed = true;
    }
    const groups = new Map<string, Watch[]>();
    for (const w of this.open()) {
      const k = w.repo.toLowerCase();
      groups.set(k, [...(groups.get(k) ?? []), w]);
    }
    for (const w of this.rerunWatches(now)) {
      const k = w.repo.toLowerCase();
      if (!groups.has(k)) groups.set(k, [w]);
    }
    for (const [key, ws] of groups) {
      this.roundJobs = new Set();
      this.roundListed = false;
      this.roundResolves = 0;
      let call: Call | null = this.plan(key, ws, now);
      let stop = false;
      while (call) {
        const r = await this.look(call, ws, now);
        if (r.changed) changed = true;
        if (r.limited) {
          limited = true;
          stop = true;
          break;
        }
        if (this.paused(now)) {
          stop = true;
          break;
        }
        call = r.answered ? this.moreRunLook(ws, now) : null;
      }
      if (stop) break;
    }
    if (this.promote(now)) changed = true;
    const lo = s.intervalSeconds;
    const hi = Math.max(lo, s.maxIntervalSeconds);
    this.interval = changed
      ? lo
      : Math.min(hi, Math.max(lo, this.interval * 2));
    this.next = now + this.interval * 1000;
    const p = this.paused(now);
    if (p) this.next = Math.max(this.next, p.until);
    if (limited) this.d.log?.(`github watch: paused until ${iso(this.next)}`);
    this.save();
    this.writeStatus(now);
  }

  async deliver(): Promise<void> {
    let told = false;
    for (const w of this.watches)
      if (
        await sendFinish(w, this.d.relay, this.now(), this.d.log, this.d.landed)
      )
        told = true;
    if (told) this.save();
  }

  private resolvePath(w: Watch): string {
    return w.kind === "pr"
      ? `repos/${w.repo}/pulls/${w.number}`
      : `repos/${w.repo}/actions/runs/${w.number}`;
  }

  private checksPath(repo: string, head: string): string {
    return `repos/${repo}/commits/${head}/check-runs?per_page=100&filter=latest`;
  }

  private jobsPath(w: Watch): string {
    return `repos/${w.repo}/actions/runs/${w.number}/jobs?per_page=100&filter=latest`;
  }

  private async ask(p: string): Promise<GhResponse> {
    try {
      return await this.d.get(p);
    } catch (e) {
      return { status: 0, headers: {}, body: null, error: String(e) };
    }
  }

  private async rest(call: Call, first: GhResponse, now: number) {
    const key = call.kind === "jobs" ? "jobs" : "check_runs";
    const body = isObj(first.body) ? first.body : {};
    const items = Array.isArray(body[key]) ? [...(body[key] as unknown[])] : [];
    const total = asNum(body.total_count) ?? items.length;
    let r = first;
    for (let page = 2; items.length < total && page <= MAX_PAGES; page++) {
      if (this.noteRate(r, now)) return r;
      r = await this.ask(`${call.path}&page=${page}`);
      if (r.status !== 200) return r;
      const more =
        isObj(r.body) && Array.isArray(r.body[key]) ? r.body[key] : [];
      if (!more.length) break;
      items.push(...more);
    }
    return { ...r, body: { ...body, total_count: total, [key]: items } };
  }

  private rerunWatches(now: number): Watch[] {
    const gap = this.d.settings().rerunLookMinutes * 60_000;
    const by = new Map<string, Watch>();
    for (const w of this.watches) {
      if (w.kind !== "run" || w.phase !== "done" || !w.head) continue;
      if ((w.doneAt ?? 0) + DONE_KEEP_MS < now) continue;
      if ((w.checkedAt ?? w.doneAt ?? 0) + gap > now) continue;
      const k = w.repo.toLowerCase();
      const o = by.get(k);
      if (!o || (w.checkedAt ?? 0) < (o.checkedAt ?? 0)) by.set(k, w);
    }
    return [...by.values()];
  }

  private async look(
    call: Call,
    ws: Watch[],
    now: number,
  ): Promise<{ changed: boolean; limited: boolean; answered: boolean }> {
    let r = await this.ask(call.path);
    if (r.status === 200 && (call.kind === "checks" || call.kind === "jobs"))
      r = await this.rest(call, r, now);
    if (this.noteRate(r, now))
      return { changed: false, limited: true, answered: false };
    if (r.status !== 200 && !(call.kind === "resolve" && r.status === 404)) {
      for (const w of ws)
        w.note = `GitHub didn't answer (${this.why(r)}); Den tries again on its next round.`;
      return { changed: false, limited: false, answered: false };
    }
    const before = new Map(ws.map((w) => [w, mark(w)]));
    const changed = this.apply(call, ws, r, now);
    for (const w of ws) {
      if (mark(w) !== before.get(w) || w.allQueued)
        w.progressAt = w.changedAt = now;
      else if (w.underway) w.progressAt = now;
    }
    return { changed, limited: false, answered: true };
  }

  private moreRunLook(ws: Watch[], now: number): Call | null {
    const runs = ws.filter((w) => w.kind === "run" && w.phase !== "done");
    const ready =
      this.roundJobs.size < RUN_JOBS_MAX &&
      runs.find((w) => w.head && w.phase === "ready" && !this.roundJobs.has(w));
    if (ready) {
      this.roundJobs.add(ready);
      ready.checkedAt = now;
      return { path: this.jobsPath(ready), kind: "jobs", watch: ready };
    }
    const unseen = runs.filter((w) => w.checkedAt !== now);
    const known = unseen.filter((w) => w.head);
    if (!this.roundListed && known.length >= 2) {
      this.roundListed = true;
      const since =
        Math.min(...known.map((w) => w.createdAt)) - RUNS_LOOKBACK_MS;
      return {
        path: `repos/${unseen[0].repo}/actions/runs?per_page=${RUNS_PAGE}&created=${encodeURIComponent(`>=${iso(since).slice(0, 19)}Z`)}`,
        kind: "runList",
      };
    }
    if (this.roundResolves >= RUN_LOOKS_MAX) return null;
    const next = unseen.sort(
      (x, y) =>
        Number(!!x.head) - Number(!!y.head) ||
        (x.checkedAt ?? 0) - (y.checkedAt ?? 0),
    )[0];
    if (!next) return null;
    this.roundResolves++;
    next.checkedAt = now;
    return { path: this.resolvePath(next), kind: "resolve", watch: next };
  }

  private roundJobs = new Set<Watch>();
  private roundListed = false;
  private roundResolves = 0;

  private plan(key: string, all: Watch[], now: number): Call {
    if (all.every((w) => w.phase === "done")) {
      all[0].checkedAt = now;
      return { path: this.resolvePath(all[0]), kind: "resolve", watch: all[0] };
    }
    const unresolved = all.find((w) => !w.head);
    if (unresolved)
      return {
        path: this.resolvePath(unresolved),
        kind: "resolve",
        watch: unresolved,
      };
    const runs = all.filter((w) => w.kind === "run");
    const ws = all.filter((w) => w.kind === "pr");
    if (runs.length && (!ws.length || !this.lastRun.has(key))) {
      this.lastRun.add(key);
      const w = runs.sort(
        (a, b) =>
          Number(b.phase === "ready") - Number(a.phase === "ready") ||
          (a.checkedAt ?? 0) - (b.checkedAt ?? 0),
      )[0];
      w.checkedAt = now;
      return w.phase === "ready"
        ? { path: this.jobsPath(w), kind: "jobs", watch: w }
        : { path: this.resolvePath(w), kind: "resolve", watch: w };
    }
    this.lastRun.delete(key);
    const due = ws.find(
      (w) =>
        w.kind === "pr" &&
        (w.headCheck === "due" ||
          now - (w.resolvedAt ?? this.since(w)) >= PR_RECHECK_MS),
    );
    if (due && !this.lastResolve.has(key)) {
      this.lastResolve.add(key);
      return { path: this.resolvePath(due), kind: "resolve", watch: due };
    }
    this.lastResolve.delete(key);
    const repo = ws[0].repo;
    const place = ws.find((w) => w.suitesDue?.length);
    if (place)
      return {
        path: `repos/${repo}/actions/runs?head_sha=${place.head}&per_page=${RUNS_PAGE}`,
        kind: "headRuns",
        head: place.head,
      };
    const heads = [...new Set(ws.map((w) => w.head!))];
    if (heads.length === 1) {
      this.lastChecks.delete(key);
      return {
        path: this.checksPath(repo, heads[0]),
        kind: "checks",
        head: heads[0],
      };
    }
    for (const w of ws)
      if (w.phase === "waiting" && now - this.since(w) >= NO_CHECKS_MS)
        w.phase = "ready";
    const own = ws
      .filter((w) => w.phase === "ready" || w.offPage)
      .sort((a, b) => (a.checkedAt ?? 0) - (b.checkedAt ?? 0));
    const allOwn = own.length === ws.length;
    if (own.length && (allOwn || !this.lastChecks.has(key))) {
      this.lastChecks.add(key);
      const first = own[0];
      const head = first.head!;
      for (const w of ws) if (w.head === head) w.checkedAt = now;
      if (first.phase === "ready")
        return { path: this.checksPath(repo, head), kind: "checks", head };
      return {
        path: `repos/${repo}/actions/runs?head_sha=${head}&per_page=${RUNS_PAGE}`,
        kind: "headRuns",
        head,
      };
    }
    this.lastChecks.delete(key);
    const since = Math.min(...ws.map((w) => w.createdAt)) - RUNS_LOOKBACK_MS;
    return {
      path: `repos/${repo}/actions/runs?per_page=${RUNS_PAGE}&created=${encodeURIComponent(`>=${iso(since).slice(0, 19)}Z`)}`,
      kind: "list",
    };
  }

  private apply(call: Call, ws: Watch[], r: GhResponse, now: number): boolean {
    if (call.kind === "resolve") {
      const w = call.watch!;
      if (r.status === 404) {
        this.finish(w, now, {
          note: `GitHub has no ${this.what(w)} (or Den's sign-in can't see it).`,
          text: `Den: GitHub watch ${w.id} ended: GitHub has no ${this.what(w)}, or Den's GitHub sign-in can't see it.`,
        });
        return true;
      }
      const before = w.head;
      const phase = w.phase;
      w.resolvedAt = now;
      if (w.kind === "pr" && before) {
        if (this.prState(w, r.body, now)) return true;
        if (w.headCheck !== "due") return false;
        w.headCheck = "done";
        return true;
      }
      this.applyResolve(w, r.body, now);
      return w.head !== before || w.phase !== phase;
    }
    if (call.kind === "jobs") return this.applyJobs(call.watch!, r.body, now);
    if (call.kind === "runList") {
      const runs = ws.filter((w) => w.kind === "run" && w.phase !== "done");
      const body = isObj(r.body) ? r.body : {};
      const seen = new Map<number, Record<string, unknown>>();
      for (const x of Array.isArray(body.workflow_runs)
        ? body.workflow_runs
        : [])
        if (isObj(x) && typeof x.id === "number") seen.set(x.id, x);
      for (const w of runs) {
        const x = seen.get(w.number);
        if (!x) continue;
        w.checkedAt = now;
        w.conclusion = asStr(x.conclusion) || undefined;
      }
      return this.applyRuns(
        runs.filter((w) => seen.has(w.number)),
        r.body,
      );
    }
    if (call.kind === "list") return this.applyRuns(ws, r.body);
    if (call.kind === "headRuns")
      return this.applyRuns(
        ws.filter((w) => w.head === call.head),
        r.body,
        true,
      );
    return this.applyChecks(
      ws.filter((w) => w.kind === "pr" && w.head === call.head),
      r.body,
      now,
    );
  }

  private applyResolve(w: Watch, body: unknown, now = this.now()): void {
    if (!isObj(body)) return;
    if (w.kind === "pr") {
      const sha = isObj(body.head) ? asStr(body.head.sha) : "";
      if (/^[0-9a-f]{7,64}$/i.test(sha)) w.head = sha;
      w.note = w.head
        ? `Watching the checks on head ${w.head.slice(0, 7)}.`
        : w.note;
      return;
    }
    const sha = asStr(body.head_sha);
    if (/^[0-9a-f]{7,64}$/i.test(sha)) w.head = sha;
    w.suite = asNum(body.check_suite_id) ?? w.suite;
    const st = asStr(body.status);
    const attempt = asNum(body.run_attempt) ?? 1;
    if (w.phase === "done") {
      if (w.attempt === undefined) {
        w.attempt = attempt;
        return;
      }
      if (attempt <= w.attempt) return;
      w.delivered = false;
      w.taken = false;
      w.text = undefined;
      w.doneAt = undefined;
      w.checks = undefined;
      w.failed = undefined;
      w.print = "";
      w.startedAt = now;
      w.progressAt = now;
    }
    w.attempt = attempt;
    w.conclusion = asStr(body.conclusion) || undefined;
    w.phase = st === "completed" ? "ready" : "running";
    w.allQueued = QUEUED.has(st);
    w.note = `The run is ${st || "known"}${attempt > 1 ? ` (attempt ${attempt})` : ""}.`;
  }

  private applyJobs(w: Watch, body: unknown, now: number): boolean {
    const jobs = (
      isObj(body) && Array.isArray(body.jobs) ? body.jobs : []
    ).filter(isObj);
    const print = JSON.stringify(
      jobs
        .map((j) => [asNum(j.id), asStr(j.status), asStr(j.conclusion)])
        .sort(),
    );
    const changed = print !== w.print;
    w.print = print;
    const at = (w.attempt ?? 1) > 1 ? `, attempt ${w.attempt}` : "";
    if (!jobs.length) {
      const how = w.conclusion ? ` (${w.conclusion})` : "";
      this.finish(w, now, {
        note: `The run completed${how} with no jobs.`,
        text: `Den: GitHub watch ${w.id} finished: ${this.what(w)}${at} completed${how} with no jobs.`,
      });
      return true;
    }
    const { counts, failed, cancelled } = tally(jobs);
    w.checks = counts;
    w.failed = failed;
    w.allQueued = jobs.every((j) => QUEUED.has(asStr(j.status)));
    if (counts.pending) {
      w.phase = "running";
      w.note = `${counts.pending} of ${jobs.length} jobs still going${at}.`;
      return changed;
    }
    const { sum, lists } = summary(counts, failed, cancelled);
    this.finish(w, now, {
      note: `Finished${at}: ${sum}.`,
      text: `Den: GitHub watch ${w.id} finished: ${this.what(w)} (head ${w.head!.slice(0, 7)}${at}): ${sum}.${lists}`,
    });
    return true;
  }

  private prState(w: Watch, body: unknown, now: number): boolean {
    if (!isObj(body)) return false;
    const head = w.head!.slice(0, 7);
    const sha = isObj(body.head) ? asStr(body.head.sha) : "";
    const so = w.checks
      ? ` Its checks so far: ${w.checks.pass} passed, ${w.checks.fail} failed, ${w.checks.skip} skipped, ${w.checks.pending} still going${w.checks.cancel ? `, ${w.checks.cancel} cancelled` : ""}.`
      : "";
    if (body.merged === true || asStr(body.merged_at)) {
      this.finish(w, now, {
        note: "The pull request merged.",
        text: `Den: GitHub watch ${w.id} ended: ${this.what(w)} merged (head ${head}).${so}`,
      });
      return true;
    }
    if (asStr(body.state) === "closed") {
      this.finish(w, now, {
        note: "The pull request was closed without merging.",
        text: `Den: GitHub watch ${w.id} ended: ${this.what(w)} was closed without merging (head ${head}).${so}`,
      });
      return true;
    }
    if (
      /^[0-9a-f]{7,64}$/i.test(sha) &&
      sha.toLowerCase() !== w.head!.toLowerCase()
    ) {
      const next = sha.slice(0, 7);
      this.finish(w, now, {
        note: `Its head was replaced by ${next} (a newer push).`,
        text: `Den: GitHub watch ${w.id} ended: ${this.what(w)}'s head ${head} was replaced by ${next} (a newer push). Watch it again for the new head's checks.${so}`,
      });
      return true;
    }
    return false;
  }

  private applyRuns(ws: Watch[], body: unknown, byHead = false): boolean {
    const runs = (
      isObj(body) && Array.isArray(body.workflow_runs) ? body.workflow_runs : []
    ).filter(isObj);
    let changed = false;
    for (const w of ws) {
      const mine =
        w.kind === "run"
          ? runs.filter((r) => r.id === w.number)
          : this.ownNewest(
              w,
              runs.filter((r) => r.head_sha === w.head),
            );
      if (!mine.length && byHead && w.suitesDue?.length) {
        w.suitesAsked = [...(w.suitesAsked ?? []), ...w.suitesDue];
        w.suitesDue = undefined;
        changed = true;
      }
      if (!mine.length) {
        if (
          w.kind === "pr" &&
          !byHead &&
          runs.length >= RUNS_PAGE &&
          !w.offPage
        ) {
          w.offPage = true;
          w.underway = true;
          w.note = `Its workflow runs are past the repo's newest ${RUNS_PAGE}; Den lists them by head next.`;
          changed = true;
        }
        continue;
      }
      if (w.kind === "run") w.suite = asNum(mine[0].check_suite_id) ?? w.suite;
      if (w.kind === "pr") {
        for (const r of mine) {
          const sid = asNum(r.check_suite_id);
          const wf = asNum(r.workflow_id) ?? -(asNum(r.id) ?? sid ?? 0);
          if (sid !== undefined) (w.suites ??= {})[String(sid)] = wf;
        }
        if (byHead && w.suitesDue?.length) {
          w.suitesAsked = [...(w.suitesAsked ?? []), ...w.suitesDue];
          w.suitesDue = undefined;
        }
      }
      const print = JSON.stringify(
        mine
          .map((r) => [asNum(r.id), asStr(r.status), asStr(r.conclusion)])
          .sort(),
      );
      if (print !== w.print) changed = true;
      w.print = print;
      const open = mine.filter((r) => r.status !== "completed").length;
      w.underway = open > 0;
      w.allQueued = mine.every((r) => QUEUED.has(asStr(r.status)));
      w.phase = open ? "running" : "ready";
      w.note = open
        ? `${open} of ${mine.length} workflow runs still going.`
        : "Its workflow runs finished; Den reads the checks next.";
    }
    return changed;
  }

  private ownNewest(
    w: Watch,
    onHead: Record<string, unknown>[],
  ): Record<string, unknown>[] {
    const newest = new Map<string, Record<string, unknown>>();
    const drop = new Set(w.dropSuites ?? []);
    for (const r of onHead) {
      const ev = asStr(r.event);
      if ((ev && !PR_EVENTS.has(ev)) || forAnotherPr(r, w.number)) {
        const sid = asNum(r.check_suite_id);
        if (sid !== undefined) drop.add(sid);
        continue;
      }
      const key = String(asNum(r.workflow_id) ?? `run:${asNum(r.id)}`);
      const had = newest.get(key);
      if (!had || runNewer(r, had)) newest.set(key, r);
    }
    const kept = [...newest.values()];
    const keptSuites = new Set(kept.map((r) => asNum(r.check_suite_id)));
    for (const r of onHead) {
      const sid = asNum(r.check_suite_id);
      if (sid !== undefined && !keptSuites.has(sid)) drop.add(sid);
    }
    for (const sid of keptSuites) if (sid !== undefined) drop.delete(sid);
    w.dropSuites = drop.size ? [...drop].sort((a, b) => a - b) : undefined;
    return kept;
  }

  private applyChecks(ws: Watch[], body: unknown, now: number): boolean {
    const every = (
      isObj(body) && Array.isArray(body.check_runs) ? body.check_runs : []
    ).filter(isObj);
    let changed = false;
    for (const w of ws) {
      const dropped = new Set(w.kind === "pr" ? (w.dropSuites ?? []) : []);
      const all = dropped.size
        ? every.filter((c) => !dropped.has(suiteOf(c) ?? -1))
        : every;
      const cs =
        w.kind === "run" && w.suite !== undefined
          ? all.filter(
              (c) => isObj(c.check_suite) && c.check_suite.id === w.suite,
            )
          : latest(all, w.suites ?? {});
      if (w.kind === "pr") {
        const due = unplaced(all, w.suites ?? {}).filter(
          (id) => !(w.suitesAsked ?? []).includes(id),
        );
        if (due.length) {
          if (!w.suitesDue?.length) changed = true;
          w.suitesDue = due;
          w.phase = "running";
          w.note = "Den reads which workflow run each check belongs to next.";
          continue;
        }
      }
      const print = JSON.stringify(
        cs
          .map((c) => [asNum(c.id), asStr(c.status), asStr(c.conclusion)])
          .sort(),
      );
      if (print !== w.print) changed = true;
      w.print = print;
      w.underway = cs.some((c) => asStr(c.status) !== "completed");
      w.allQueued =
        cs.length > 0 && cs.every((c) => QUEUED.has(asStr(c.status)));
      if (!cs.length) {
        if (now - this.since(w) >= NO_CHECKS_MS) {
          this.finish(w, now, {
            note: "No checks ran.",
            text: `Den: GitHub watch ${w.id} finished: ${this.what(w)} (head ${w.head!.slice(0, 7)}) has no checks: none started within ${NO_CHECKS_MS / 60_000} minutes.`,
          });
          changed = true;
        } else {
          w.phase = "waiting";
          w.note = `No checks on head ${w.head!.slice(0, 7)} yet.`;
        }
        continue;
      }
      const { counts, failed, cancelled } = tally(cs);
      w.checks = counts;
      w.failed = failed;
      if (counts.pending) {
        w.phase = "running";
        w.note = `${counts.pending} of ${cs.length} checks still going.`;
        continue;
      }
      if (counts.cancel && w.kind === "pr" && w.headCheck !== "done") {
        if (w.headCheck !== "due") changed = true;
        w.headCheck = "due";
        w.phase = "running";
        w.note = `${counts.cancel} of ${cs.length} checks were cancelled; Den looks at the pull request's head before it reports.`;
        continue;
      }
      const { sum, lists } = summary(counts, failed, cancelled);
      this.finish(w, now, {
        note: `Finished: ${sum}.`,
        text: `Den: GitHub watch ${w.id} finished: ${this.what(w)} (head ${w.head!.slice(0, 7)}): ${sum}.${lists}`,
      });
      changed = true;
    }
    return changed;
  }

  private finish(
    w: Watch,
    now: number,
    o: { note: string; text: string },
  ): void {
    w.phase = "done";
    w.doneAt = now;
    w.note = o.note;
    w.text = o.text.replace(/[\r\n]+/g, " ");
  }

  noteRate(r: GhResponse, now = this.now()): boolean {
    const h = r.headers ?? {};
    const rem = Number(h["x-ratelimit-remaining"]);
    const lim = Number(h["x-ratelimit-limit"]);
    const reset = Number(h["x-ratelimit-reset"]);
    if (h["x-ratelimit-remaining"] !== undefined && Number.isFinite(rem))
      this.remaining = rem;
    if (h["x-ratelimit-limit"] !== undefined && Number.isFinite(lim))
      this.limit = lim;
    if (h["x-ratelimit-reset"] !== undefined && Number.isFinite(reset))
      this.resetAt = reset * 1000;
    if (r.status === 403 || r.status === 429) {
      const ra = Number(h["retry-after"]);
      if (h["retry-after"] !== undefined && Number.isFinite(ra) && ra >= 0) {
        this.pauseUntil(now + ra * 1000, "retry");
        return true;
      }
      if (this.remaining === 0 && this.resetAt !== null && this.resetAt > now) {
        this.pauseUntil(this.resetAt, "budget");
        return true;
      }
      const msg = isObj(r.body) ? asStr(r.body.message) : "";
      if (r.status === 429 || /rate limit/i.test(msg)) {
        this.pauseUntil(now + SECONDARY_WAIT_MS, "secondary");
        return true;
      }
    }
    const low = this.budgetLow(now, this.d.settings());
    if (low) this.pauseUntil(low, "budget");
    return false;
  }

  private budgetLow(now: number, s: GithubWatchSettings): number | null {
    if (this.remaining === null || this.resetAt === null) return null;
    if (this.resetAt <= now) return null;
    return this.remaining < s.budgetFloor ? this.resetAt : null;
  }

  private cap(now: number, s: GithubWatchSettings): number {
    if (this.remaining === null || this.resetAt === null || this.resetAt <= now)
      return s.watchesMax;
    const looks = Math.max(
      1,
      Math.ceil((this.resetAt - now) / 1000 / s.intervalSeconds),
    );
    const paid = Math.floor((this.remaining - s.budgetFloor) / looks);
    return Math.min(CAP_CEILING, Math.max(s.watchesMax, paid));
  }

  private open(): Watch[] {
    return this.watches.filter((w) => w.phase !== "done" && !w.queued);
  }

  private since(w: Watch): number {
    return w.startedAt ?? w.createdAt;
  }

  private progressed(w: Watch): number {
    return w.progressAt ?? this.since(w);
  }

  private changed(w: Watch): number {
    return w.changedAt ?? this.progressed(w);
  }

  private stale(s: GithubWatchSettings): {
    ms: number;
    minutes: number;
    why: string;
  } {
    const set = s.staleMinutes * 60_000;
    const look = 2 * this.interval * 1000;
    if (set >= look)
      return {
        ms: set,
        minutes: s.staleMinutes,
        why: "github.watch_stale_minutes",
      };
    return {
      ms: look,
      minutes: Math.ceil(look / 60_000),
      why: `twice Den's ${this.interval}-second interval; github.watch_stale_minutes is ${s.staleMinutes}`,
    };
  }

  private oldest(): string | null {
    const o = this.open();
    return o.length ? iso(Math.min(...o.map((w) => this.since(w)))) : null;
  }

  private openCounts(open: Watch[]): string {
    const n = { waiting: 0, running: 0 };
    for (const w of open) n[w.phase === "waiting" ? "waiting" : "running"]++;
    const stale = open.filter(
      (w) =>
        this.now() - this.progressed(w) >= this.stale(this.d.settings()).ms / 2,
    ).length;
    return `${n.waiting} waiting for checks, ${n.running} running, ${stale} with no progress for half the stale bound`;
  }

  private promote(now: number): number {
    const s = this.d.settings();
    let room = this.cap(now, s) - this.open().length;
    let n = 0;
    for (const w of this.watches) {
      if (room <= 0) break;
      if (!w.queued) continue;
      w.queued = false;
      w.startedAt = now;
      w.progressAt = w.changedAt = now;
      w.note = "Den looks at it on its next round.";
      room--;
      n++;
    }
    if (n) {
      this.interval = s.intervalSeconds;
      this.next = Math.min(this.next, now);
      this.save();
    }
    return n;
  }

  private pauseUntil(until: number, why: PauseWhy): void {
    if (!this.pause || this.pause.until < until) this.pause = { until, why };
  }

  paused(now = this.now()): { until: number; why: PauseWhy } | null {
    return this.pause && this.pause.until > now ? this.pause : null;
  }

  private what(w: Watch): string {
    return w.kind === "pr"
      ? `${w.repo} pull request ${w.number}`
      : `${w.repo} run ${w.number}`;
  }

  private why(r: GhResponse): string {
    if (r.status === 0) return r.error || "no answer";
    const msg = isObj(r.body) ? asStr(r.body.message) : "";
    return `HTTP ${r.status}${msg ? `: ${msg.slice(0, 120)}` : ""}`;
  }

  private pauseNote(p: { until: number; why: PauseWhy }): string {
    const s = this.d.settings();
    if (p.why === "budget")
      return `Paused: GitHub's API budget is low (${this.remaining} calls left, Den's floor is ${s.budgetFloor}). Den looks again after GitHub's reset at ${iso(p.until)}.`;
    if (p.why === "retry")
      return `Paused: GitHub asked Den to wait (Retry-After). Den looks again at ${iso(p.until)}.`;
    return `Paused: GitHub's secondary rate limit. Den looks again at ${iso(p.until)}.`;
  }

  private view(w: Watch): WatchView {
    if (w.queued) {
      const ahead = this.watches
        .filter((x) => x.queued)
        .findIndex((x) => x === w);
      return {
        id: w.id,
        repo: w.repo,
        ...(w.kind === "pr" ? { pr: w.number } : { run: w.number }),
        head: null,
        state: "queued",
        note: `Queued, ${ahead} ahead: Den watches at most ${this.cap(this.now(), this.d.settings())} at once now, and starts it when a slot frees.`,
        delivered: false,
        createdAt: iso(w.createdAt),
      };
    }
    const p = w.phase === "done" ? null : this.paused(this.now());
    return {
      id: w.id,
      repo: w.repo,
      ...(w.kind === "pr" ? { pr: w.number } : { run: w.number }),
      head: w.head ?? null,
      state: p ? "paused" : w.phase === "ready" ? "running" : w.phase,
      note: p ? this.pauseNote(p) : w.note,
      ...(w.checks ? { checks: { ...w.checks } } : {}),
      ...(w.failed && w.failed.length ? { failed: [...w.failed] } : {}),
      delivered: !!w.delivered,
      createdAt: iso(w.createdAt),
    };
  }

  private prune(now: number): void {
    const before = this.watches.length;
    this.watches = this.watches.filter(
      (w) =>
        !(w.delivered && (w.deliveredAt ?? w.doneAt ?? 0) + DONE_KEEP_MS < now),
    );
    if (this.watches.length !== before) this.save();
  }

  private load(): void {
    if (!this.d.file) return;
    try {
      const j = JSON.parse(fs.readFileSync(this.d.file, "utf-8")) as {
        watches?: unknown;
      };
      if (Array.isArray(j.watches))
        this.watches = j.watches.filter(
          (w): w is Watch =>
            isObj(w) &&
            typeof w.id === "string" &&
            typeof w.agent === "string" &&
            typeof w.repo === "string" &&
            isRepoName(w.repo) &&
            (w.kind === "pr" || w.kind === "run") &&
            typeof w.number === "number",
        );
    } catch {
      /* empty */
    }
  }

  private save(): void {
    if (!this.d.file) return;
    writeJson(this.d.file, { watches: this.watches });
  }

  private writeStatus(now: number): void {
    if (!this.d.statusFile) return;
    void now;
    writeJson(this.d.statusFile, this.status());
  }
}

function tally(cs: Record<string, unknown>[]): {
  counts: CheckCounts;
  failed: { name: string; url: string }[];
  cancelled: { name: string; url: string }[];
} {
  const counts: CheckCounts = { pass: 0, fail: 0, skip: 0, pending: 0 };
  const failed: { name: string; url: string }[] = [];
  const cancelled: { name: string; url: string }[] = [];
  const named = (c: Record<string, unknown>) => ({
    name: asStr(c.name) || `check ${asNum(c.id) ?? "?"}`,
    url: asStr(c.html_url) || asStr(c.details_url),
  });
  for (const c of cs) {
    const concl = asStr(c.conclusion);
    if (c.status !== "completed") counts.pending++;
    else if (PASS.has(concl)) counts.pass++;
    else if (SKIP.has(concl) || !concl) counts.skip++;
    else if (CANCEL.has(concl)) {
      counts.cancel = (counts.cancel ?? 0) + 1;
      cancelled.push(named(c));
    } else {
      counts.fail++;
      failed.push(named(c));
    }
  }
  return { counts, failed, cancelled };
}

function latest(
  cs: Record<string, unknown>[],
  suites: Record<string, number>,
): Record<string, unknown>[] {
  const at = (c: Record<string, unknown>) => Date.parse(asStr(c.started_at));
  const newer = (a: Record<string, unknown>, b: Record<string, unknown>) => {
    const ta = at(a);
    const tb = at(b);
    if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta > tb;
    return (asNum(a.id) ?? 0) > (asNum(b.id) ?? 0);
  };
  const by = new Map<string, Record<string, unknown>>();
  for (const c of cs) {
    const key = checkKey(c, suites);
    const had = by.get(key);
    if (!had || newer(c, had)) by.set(key, c);
  }
  return [...by.values()];
}

const suiteOf = (c: Record<string, unknown>) =>
  isObj(c.check_suite) ? asNum(c.check_suite.id) : undefined;

function checkKey(
  c: Record<string, unknown>,
  suites: Record<string, number>,
): string {
  const sid = suiteOf(c);
  const wf = sid === undefined ? undefined : suites[String(sid)];
  if (wf !== undefined) return `wf:${wf}|${asStr(c.name)}`;
  const app = isObj(c.app) ? (asNum(c.app.id) ?? asStr(c.app.slug)) : "";
  return `app:${app}|${sid ?? `id:${asNum(c.id)}`}|${asStr(c.name)}`;
}

function unplaced(
  cs: Record<string, unknown>[],
  suites: Record<string, number>,
): number[] {
  const by = new Map<string, Set<number>>();
  const out = new Set<number>();
  for (const c of cs) {
    const sid = suiteOf(c);
    if (sid === undefined) continue;
    const n = asStr(c.name);
    by.set(n, (by.get(n) ?? new Set()).add(sid));
    const done = asStr(c.status) === "completed";
    const bad =
      done && !PASS.has(asStr(c.conclusion)) && !SKIP.has(asStr(c.conclusion));
    if (bad && suites[String(sid)] === undefined) out.add(sid);
  }
  for (const ids of by.values())
    if (ids.size > 1)
      for (const id of ids) if (suites[String(id)] === undefined) out.add(id);
  return [...out].sort((a, b) => a - b);
}

function summary(
  counts: CheckCounts,
  failed: { name: string; url: string }[],
  cancelled: { name: string; url: string }[],
): { sum: string; lists: string } {
  const sum =
    `${counts.pass} passed, ${counts.fail} failed, ${counts.skip} skipped` +
    (counts.cancel ? `, ${counts.cancel} cancelled` : "");
  const list = (l: { name: string; url: string }[]) =>
    l.map((f) => `${f.name} (${f.url})`).join("; ");
  const lists =
    (failed.length ? ` Failed: ${list(failed)}.` : "") +
      (cancelled.length ? ` Cancelled, not passed: ${list(cancelled)}.` : "") ||
    " All passed.";
  return { sum, lists };
}

const mark = (w: Watch) => `${w.phase}|${w.head ?? ""}|${w.print}`;

function writeJson(file: string, v: unknown): void {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeFileAtomic(file, JSON.stringify(v, null, 2) + "\n", { mode: 0o600 });
  } catch {
    /* empty */
  }
}
