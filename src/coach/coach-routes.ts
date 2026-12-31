import { stillWaiting, type CoachToldLog } from "./told.js";
import type * as http from "http";
import type { CoachReport } from "./breakdown.js";
import type {
  CoachFinding,
  DismissResult,
  Dismissal,
  UndismissResult,
} from "./findings.js";
import type { CoachSettings } from "./settings.js";
import type { Improved } from "./improved.js";
import { buildCoachPage } from "./page.js";
import type { CoachPage } from "./page-shape.js";
import { coachRunTracker, type RunTracker } from "./run-state.js";
import { COACH_PERSON_ONLY } from "./person-only.js";
import type { Measures } from "./measures/types.js";
import { weekOf } from "./measures/week.js";

export const COACH_ROUTES = [
  "/api/coach",
  "/api/coach/run",
  "/api/coach/worth",
  "/api/coach/page",
  "/api/coach/measures",
  "/api/coach/seen",
  "/api/coach/turn-on",
  "/api/coach/dismiss",
  "/api/coach/undismiss",
] as const;

export interface CoachAuditEntry {
  verb:
    | "coach-run"
    | "coach-dismiss"
    | "coach-undismiss"
    | "coach-turn-on"
    | "coach-seen";
  detail: string;
  outcome?: "refused";
  reason?: string;
}

export interface CoachRouteDeps {
  landed?: (line: string) => boolean;
  told?: Pick<CoachToldLog, "read" | "waiting" | "arrived">;
  running?: (agent: string) => Promise<boolean>;
  sendJson: (res: http.ServerResponse, body: unknown, status?: number) => void;
  notAPerson: (req: http.IncomingMessage) => boolean;
  settings: () => CoachSettings;
  latest: () => CoachReport | null;
  run: (
    progress?: (done: number, total: number) => void,
  ) => Promise<CoachReport>;
  now?: () => number;
  audit: (req: http.IncomingMessage, e: CoachAuditEntry) => void;
  findings: (report: CoachReport | null) => {
    open: CoachFinding[];
    dismissed: Dismissal[];
    improved?: Record<string, unknown>;
  };
  dismiss: (id: string, reason: string) => DismissResult;
  undismiss: (id: string) => UndismissResult;
  readBody: (req: http.IncomingMessage) => Promise<string>;
  tracker?: RunTracker;
  seen?: { read: () => string[]; mark: (ids: readonly string[]) => void };
  nextAt?: () => number | null;
  turnOn?: () => void;
  measures?: () => Measures | null;
}

export function coachPageOf(
  d: CoachRouteDeps,
  stopped?: ReadonlySet<string>,
): CoachPage {
  const report = d.latest();
  const f = d.findings(report);
  return buildCoachPage({
    settings: d.settings(),
    report,
    open: f.open,
    improved: (f.improved ?? {}) as Record<string, Improved>,
    run: (d.tracker ?? coachRunTracker).snapshot(),
    seen: d.seen?.read() ?? [],
    nextAt: d.nextAt?.() ?? null,
    ...(stopped ? { stopped } : {}),
    ...(d.told ? { told: d.told.read() } : {}),
    ...(d.told
      ? { waiting: stillWaiting(d.told, d.landed ?? (() => false)) }
      : {}),
  });
}

async function stoppedAgents(d: CoachRouteDeps): Promise<Set<string>> {
  const out = new Set<string>();
  const { running } = d;
  if (!running) return out;
  const agents = new Set(d.findings(d.latest()).open.map((f) => f.agent));
  await Promise.all(
    [...agents].map(async (a) => {
      if (!(await running(a).catch(() => true))) out.add(a);
    }),
  );
  return out;
}

function measuresRoute(
  res: http.ServerResponse,
  method: string,
  d: CoachRouteDeps,
): true {
  if (method !== "GET" && method !== "HEAD") {
    res.setHeader?.("Allow", "GET, HEAD");
    d.sendJson(res, { ok: false, error: "use GET" }, 405);
    return true;
  }
  d.sendJson(res, {
    ok: true,
    thisWeek: weekOf(Date.now()),
    weeks: d.measures?.()?.weeks ?? {},
  });
  return true;
}

export async function handleCoachRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: CoachRouteDeps,
): Promise<boolean> {
  const method = (req.method ?? "GET").toUpperCase();
  const tracker = d.tracker ?? coachRunTracker;
  if (pathname === "/api/coach") {
    if (method !== "GET" && method !== "HEAD") {
      res.setHeader?.("Allow", "GET, HEAD");
      d.sendJson(res, { ok: false, error: "use GET" }, 405);
      return true;
    }
    const report = d.latest();
    const f = d.findings(report);
    const run = tracker.snapshot();
    d.sendJson(res, {
      ok: true,
      settings: d.settings(),
      report,
      running: run.running,
      progress: run.progress,
      failed: run.failed,
      findings: f.open,
      dismissed: f.dismissed,
      improved: f.improved ?? {},
    });
    return true;
  }
  if (pathname === "/api/coach/worth") {
    if (method !== "GET" && method !== "HEAD") {
      res.setHeader?.("Allow", "GET, HEAD");
      d.sendJson(res, { ok: false, error: "use GET" }, 405);
      return true;
    }
    const on = d.settings().enabled;
    const report = d.latest();
    const worth =
      on && report
        ? d
            .findings(report)
            .open.filter((f) => f.apply)
            .map((f) => f.id)
        : [];
    const seen = new Set(d.seen?.read() ?? []);
    d.sendJson(res, {
      ok: true,
      on,
      ranAt: report?.ranAt ?? null,
      worth,
      unseen: worth.filter((id) => !seen.has(id)),
    });
    return true;
  }
  if (pathname === "/api/coach/page") {
    if (method !== "GET" && method !== "HEAD") {
      res.setHeader?.("Allow", "GET, HEAD");
      d.sendJson(res, { ok: false, error: "use GET" }, 405);
      return true;
    }
    d.sendJson(res, coachPageOf(d, await stoppedAgents(d)));
    return true;
  }
  if (pathname === "/api/coach/measures") return measuresRoute(res, method, d);
  if (pathname === "/api/coach/seen") return markSeenRoute(req, res, method, d);
  if (pathname === "/api/coach/turn-on") return turnOn(req, res, method, d);
  if (pathname === "/api/coach/dismiss") return dismiss(req, res, method, d);
  if (pathname === "/api/coach/undismiss")
    return undismiss(req, res, method, d);
  if (pathname !== "/api/coach/run") return false;
  if (method !== "POST") {
    res.setHeader?.("Allow", "POST");
    d.sendJson(res, { ok: false, error: "use POST" }, 405);
    return true;
  }
  const refuse = (status: number, code: string, error: string) => {
    d.audit(req, {
      verb: "coach-run",
      detail: "Coach run refused",
      outcome: "refused",
      reason: code,
    });
    d.sendJson(res, { ok: false, code, error }, status);
    return true;
  };
  if (d.notAPerson(req))
    return refuse(403, COACH_PERSON_ONLY.code, COACH_PERSON_ONLY.error);
  if (!d.settings().enabled)
    return refuse(
      409,
      "coach_off",
      "The Coach is off. Turn it on in Settings › Agents › Coach.",
    );
  if (tracker.snapshot().running)
    return refuse(
      409,
      "already_running",
      "The Coach is running now. Its report shows here when it ends.",
    );
  const out = await tracker.start(d.run, d.now ?? Date.now);
  if (out.ok) {
    d.audit(req, { verb: "coach-run", detail: "Coach run (read-only)" });
    d.sendJson(res, { ok: true, report: out.report });
  } else
    d.sendJson(
      res,
      {
        ok: false,
        code: "run_failed",
        error: `The Coach run failed: ${out.error}`,
      },
      500,
    );
  return true;
}

async function dismiss(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  method: string,
  d: CoachRouteDeps,
): Promise<boolean> {
  if (method !== "POST") {
    res.setHeader?.("Allow", "POST");
    d.sendJson(res, { ok: false, error: "use POST" }, 405);
    return true;
  }
  if (d.notAPerson(req)) {
    d.audit(req, {
      verb: "coach-dismiss",
      detail: "Coach dismiss refused",
      outcome: "refused",
      reason: "person_only",
    });
    d.sendJson(
      res,
      {
        ok: false,
        code: "person_only",
        error: "Only a person dismisses a Coach finding: an agent can't.",
      },
      403,
    );
    return true;
  }
  let body: { id?: unknown; reason?: unknown };
  try {
    body = JSON.parse(await d.readBody(req)) as typeof body;
  } catch {
    body = {};
  }
  if (
    !body ||
    typeof body !== "object" ||
    typeof body.id !== "string" ||
    (body.reason !== undefined && typeof body.reason !== "string")
  ) {
    d.sendJson(
      res,
      {
        ok: false,
        code: "bad_body",
        error: 'Send { "id": "<finding id>" }, with "reason" if you like.',
      },
      400,
    );
    return true;
  }
  const why = typeof body.reason === "string" ? body.reason.trim() : "";
  const r = d.dismiss(body.id, why);
  if (!r.ok) {
    d.sendJson(res, { ok: false, code: r.code, error: r.error }, 400);
    return true;
  }
  d.audit(req, {
    verb: "coach-dismiss",
    detail: why
      ? `Coach finding ${body.id} dismissed: ${why}`
      : `Coach finding ${body.id} dismissed`,
  });
  d.sendJson(res, { ok: true });
  return true;
}

async function undismiss(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  method: string,
  d: CoachRouteDeps,
): Promise<boolean> {
  if (method !== "POST") {
    res.setHeader?.("Allow", "POST");
    d.sendJson(res, { ok: false, error: "use POST" }, 405);
    return true;
  }
  if (d.notAPerson(req)) {
    d.audit(req, {
      verb: "coach-undismiss",
      detail: "Coach undismiss refused",
      outcome: "refused",
      reason: "person_only",
    });
    d.sendJson(
      res,
      {
        ok: false,
        code: "person_only",
        error: "Only a person takes a dismissal back: an agent can't.",
      },
      403,
    );
    return true;
  }
  let body: { id?: unknown };
  try {
    body = JSON.parse(await d.readBody(req)) as typeof body;
  } catch {
    body = {};
  }
  if (!body || typeof body !== "object" || typeof body.id !== "string") {
    d.sendJson(
      res,
      { ok: false, code: "bad_body", error: 'Send { "id": "<finding id>" }.' },
      400,
    );
    return true;
  }
  const r = d.undismiss(body.id);
  if (!r.ok) {
    d.sendJson(
      res,
      { ok: false, code: r.code, error: r.error },
      r.code === "not_dismissed" ? 404 : 400,
    );
    return true;
  }
  d.audit(req, {
    verb: "coach-undismiss",
    detail: `Coach finding ${body.id} dismissal taken back`,
  });
  d.sendJson(res, { ok: true });
  return true;
}

function personOnly(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  d: CoachRouteDeps,
  verb: CoachAuditEntry["verb"],
  error: string,
): boolean {
  if (!d.notAPerson(req)) return false;
  d.audit(req, {
    verb,
    detail: `${verb} refused`,
    outcome: "refused",
    reason: "person_only",
  });
  d.sendJson(res, { ok: false, code: "person_only", error }, 403);
  return true;
}

async function markSeenRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  method: string,
  d: CoachRouteDeps,
): Promise<boolean> {
  if (method !== "POST") {
    res.setHeader?.("Allow", "POST");
    d.sendJson(res, { ok: false, error: "use POST" }, 405);
    return true;
  }
  if (
    personOnly(
      req,
      res,
      d,
      "coach-seen",
      "Only a person marks Coach findings seen: an agent can't.",
    )
  )
    return true;
  d.seen?.mark(coachPageOf(d).worth.map((f) => f.id));
  d.sendJson(res, { ok: true });
  return true;
}

async function turnOn(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  method: string,
  d: CoachRouteDeps,
): Promise<boolean> {
  if (method !== "POST") {
    res.setHeader?.("Allow", "POST");
    d.sendJson(res, { ok: false, error: "use POST" }, 405);
    return true;
  }
  if (
    personOnly(
      req,
      res,
      d,
      "coach-turn-on",
      "Only a person turns the Coach on from the Coach page: an agent can't.",
    )
  )
    return true;
  d.turnOn?.();
  d.audit(req, { verb: "coach-turn-on", detail: "Coach turned on" });
  d.sendJson(res, { ok: true, enabled: true });
  return true;
}
