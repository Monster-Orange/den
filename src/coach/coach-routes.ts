import type * as http from "http";
import type { CoachReport } from "./breakdown.js";
import type {
  CoachFinding,
  DismissResult,
  Dismissal,
  UndismissResult,
} from "./findings.js";
import type { CoachSettings } from "./settings.js";
import type { RunTracker } from "./run-state.js";
import { redactSecrets } from "../secrets/redact.js";

export const COACH_ROUTES = [
  "/api/coach",
  "/api/coach/run",
  "/api/coach/worth",
  "/api/coach/page",
  "/api/coach/seen",
  "/api/coach/turn-on",
  "/api/coach/dismiss",
  "/api/coach/undismiss",
] as const;

export interface CoachAuditEntry {
  verb: "coach-run" | "coach-dismiss" | "coach-undismiss";
  detail: string;
  outcome?: "refused";
  reason?: string;
}

export interface CoachRouteDeps {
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
}

let running: Promise<unknown> | null = null;
let progress: { done: number; total: number } | null = null;
let failed: { at: string; error: string } | null = null;

export async function handleCoachRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: CoachRouteDeps,
): Promise<boolean> {
  const method = (req.method ?? "GET").toUpperCase();
  if (pathname === "/api/coach") {
    if (method !== "GET" && method !== "HEAD") {
      res.setHeader?.("Allow", "GET, HEAD");
      d.sendJson(res, { ok: false, error: "use GET" }, 405);
      return true;
    }
    const report = d.latest();
    const f = d.findings(report);
    d.sendJson(res, {
      ok: true,
      settings: d.settings(),
      report,
      running: running !== null,
      progress: running ? progress : null,
      failed,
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
    d.sendJson(res, {
      ok: true,
      on,
      ranAt: report?.ranAt ?? null,
      worth:
        on && report
          ? d
              .findings(report)
              .open.filter((f) => f.apply)
              .map((f) => f.id)
          : [],
    });
    return true;
  }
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
    return refuse(
      403,
      "person_only",
      "Only a person runs the Coach, from the Coach tab: an agent can't.",
    );
  if (!d.settings().enabled)
    return refuse(
      409,
      "coach_off",
      "The Coach is off. Turn it on in Settings › Agents › Coach.",
    );
  if (running)
    return refuse(
      409,
      "already_running",
      "The Coach is running now. Its report shows here when it ends.",
    );
  progress = null;
  const run = d.run((done, total) => {
    progress = { done, total };
  });
  running = run;
  try {
    const report = await run;
    failed = null;
    d.audit(req, { verb: "coach-run", detail: "Coach run (read-only)" });
    d.sendJson(res, { ok: true, report });
  } catch (e) {
    const message = redactSecrets(String((e as Error)?.message ?? e));
    failed = {
      at: new Date((d.now ?? Date.now)()).toISOString(),
      error: message.slice(0, 300),
    };
    d.sendJson(
      res,
      {
        ok: false,
        code: "run_failed",
        error: `The Coach run failed: ${message}`,
      },
      500,
    );
  } finally {
    running = null;
    progress = null;
  }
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
