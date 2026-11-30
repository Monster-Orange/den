
import {
  releaseService,
  type DeployPlanEntry,
  type ReleaseEvent,
} from "./release-service.js";
import {
  recordInvocation,
  recordFailure,
} from "../logs-audit/dev-metrics/emit.js";

export interface DeploySessionInfo {
  id: string;
  label: string;
  env: string;
  mode: string;
  status: "running" | "done";
  ok: boolean | null;
  startedAt: number;
  endedAt: number | null;
  repos: string[];
}

type Subscriber = (ev: ReleaseEvent) => void;

interface Session extends DeploySessionInfo {
  events: ReleaseEvent[];
  subs: Set<Subscriber>;
  dismissed: boolean;
}

const MAX_EVENTS = 5000;

const MAX_FINISHED_SESSIONS = 20;

function newId(): string {
  return `dep_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

class DeploySessionManager {
  private sessions = new Map<string, Session>();

  private info(s: Session): DeploySessionInfo {
    const { events: _e, subs: _s, dismissed: _d, ...info } = s;
    void _e;
    void _s;
    void _d;
    return info;
  }

  active(): DeploySessionInfo[] {
    return [...this.sessions.values()]
      .filter((s) => !s.dismissed)
      .sort((a, b) => b.startedAt - a.startedAt)
      .map((s) => this.info(s));
  }

  busy(): boolean {
    return [...this.sessions.values()].some(
      (s) => !s.dismissed && s.status === "running",
    );
  }

  conflicts(env: string, plan: DeployPlanEntry[]): string[] {
    const live = new Set<string>();
    for (const s of this.sessions.values()) {
      if (s.dismissed || s.status !== "running" || s.env !== env) continue;
      for (const r of s.repos) live.add(r);
    }
    return plan.map((p) => p.repo).filter((r) => live.has(r));
  }

  start(opts: {
    env: string;
    mode: string;
    label: string;
    plan: DeployPlanEntry[];
    notices?: ReleaseEvent[];
  }): DeploySessionInfo {
    const session: Session = {
      id: newId(),
      label: opts.label,
      env: opts.env,
      mode: opts.mode,
      status: "running",
      ok: null,
      startedAt: Date.now(),
      endedAt: null,
      repos: opts.plan.map((p) => p.repo),
      events: [],
      subs: new Set(),
      dismissed: false,
    };
    this.sessions.set(session.id, session);
    this.prune();

    const emit = (ev: ReleaseEvent): void => {
      session.events.push(ev);
      if (session.events.length > MAX_EVENTS) {
        session.events.splice(0, session.events.length - MAX_EVENTS);
      }
      for (const sub of session.subs) {
        try {
          sub(ev);
        } catch {
          /* empty */
        }
      }
    };

    for (const n of opts.notices ?? []) emit(n);

    const startedAt = session.startedAt;
    void releaseService
      .deploy(opts.env, opts.plan, emit, () => session.dismissed)
      .then((ok) => {
        session.ok = ok;
        recordInvocation({
          command: "release.deploy",
          surface: "ux",
          durationMs: Date.now() - startedAt,
          exit: ok ? 0 : 1,
          extra: { mode: opts.mode, env: opts.env, repos: opts.plan.length },
        });
      })
      .catch((e) => {
        session.ok = false;
        recordFailure({
          command: "release.deploy",
          surface: "ux",
          reason:
            (e as { constructor?: { name?: string } })?.constructor?.name ??
            "Error",
        });
        emit({
          type: "log",
          level: "error",
          text: `Deploy error: ${(e as Error).message}`,
        });
        emit({ type: "done", ok: false, summary: "Deploy error." });
      })
      .finally(() => {
        session.status = "done";
        session.endedAt = Date.now();
        if (session.dismissed) this.sessions.delete(session.id);
      });

    return this.info(session);
  }

  private prune(): void {
    const finished = [...this.sessions.values()]
      .filter((s) => s.status === "done")
      .sort((a, b) => (a.endedAt ?? 0) - (b.endedAt ?? 0));
    const excess = finished.length - MAX_FINISHED_SESSIONS;
    for (let i = 0; i < excess; i++) this.sessions.delete(finished[i].id);
  }

  attach(id: string, sub: Subscriber): (() => void) | null {
    const s = this.sessions.get(id);
    if (!s || s.dismissed) return null;
    for (const ev of s.events) {
      try {
        sub(ev);
      } catch {
        /* empty */
      }
    }
    s.subs.add(sub);
    return () => {
      s.subs.delete(sub);
    };
  }

  dismiss(id: string): boolean {
    const s = this.sessions.get(id);
    if (!s) return false;
    s.dismissed = true;
    if (s.status === "done") this.sessions.delete(id);
    return true;
  }
}

export const deploySessions = new DeploySessionManager();
