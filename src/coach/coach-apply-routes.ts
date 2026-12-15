import type * as http from "http";
import type { ApplyLink, ApplyState } from "./applies.js";
import {
  coachApplyFor,
  type CoachFinding,
  type PersonaOf,
} from "./findings.js";
import { measureOf } from "./improved.js";

export const COACH_APPLY_ROUTES = [
  "/api/coach/apply",
  "/api/coach/tell",
] as const;

export interface CoachAskBlock {
  finding: string;
  kind: string;
  persona: string;
  vars: Record<string, string | number>;
}

function coachAskFor(
  f: CoachFinding,
  persona: string,
  line: number | undefined,
): CoachAskBlock {
  const e = f.evidence ?? {};
  const given: Record<string, number | undefined> =
    {
      subagent_opus: { n: e.subagent_opus_pct, calls: e.subagent_calls },
      polling: { n: e.polls_per_day },
      denials: { n: e.denials_per_day },
      ask_r12: { n: e.asks, pct: e.ask_r12_pass_pct },
    }[f.kind as "subagent_opus"] ?? {};
  const vars: Record<string, string | number> = { agent: f.agent };
  for (const [k, v] of Object.entries({ ...given, line }))
    if (typeof v === "number" && Number.isFinite(v)) vars[k] = v;
  return { finding: f.id, kind: f.kind, persona, vars };
}

const asking = new Set<string>();

const isStrings = (v: unknown) =>
  Array.isArray(v) && v.length <= 20 && v.every((x) => typeof x === "string");

export function tellText(f: CoachFinding): string {
  const examples = [
    ...(f.samples ?? []).map((s) => s.text),
    ...(f.refused ?? []).map((r) => `refused ${r.n} times: ${r.label}`),
  ].slice(0, 3);
  return [
    `Coach, from your person: ${f.title} ${f.proposal}`,
    ...examples.map((x, i) => `Example ${i + 1}: ${x}`),
    "Fix how you work from now on.",
  ].join(" ");
}

export interface CoachApplyDeps {
  sendJson: (res: http.ServerResponse, body: unknown, status?: number) => void;
  notAPerson: (req: http.IncomingMessage) => boolean;
  readBody: (req: http.IncomingMessage) => Promise<string>;
  audit: (
    req: http.IncomingMessage,
    e: {
      verb: "coach-apply" | "coach-tell";
      detail: string;
      outcome?: "refused";
      reason?: string;
    },
  ) => void;
  openFindings: () => CoachFinding[];
  linkOf: (id: string) => ApplyLink | null;
  stateOf: (approval: string) => ApplyState;
  ask: (
    req: http.IncomingMessage,
    body: { action: string; args: Record<string, unknown>; note: string },
    opts: { coach: CoachAskBlock },
  ) => Promise<{ status: number; body: Record<string, unknown> }>;
  lineOf?: (kind: string) => number | undefined;
  link: (id: string, approval: string, at: string, was?: number) => void;
  personaOf?: PersonaOf;
  running: (agent: string) => Promise<boolean>;
  tell: (agent: string, text: string) => void;
  projectExists?: (ws: string) => boolean;
  now?: () => number;
}

export async function handleCoachApplyRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: CoachApplyDeps,
): Promise<boolean> {
  if (!(COACH_APPLY_ROUTES as readonly string[]).includes(pathname))
    return false;
  const telling = pathname === "/api/coach/tell";
  const verb = telling ? "coach-tell" : "coach-apply";
  const method = (req.method ?? "GET").toUpperCase();
  if (method !== "POST") {
    res.setHeader?.("Allow", "POST");
    d.sendJson(res, { ok: false, error: "use POST" }, 405);
    return true;
  }
  const answer = (status: number, code: string, error: string) =>
    d.sendJson(res, { ok: false, code, error }, status);
  if (d.notAPerson(req)) {
    d.audit(req, {
      verb,
      detail: telling ? "Coach Tell refused" : "Coach Apply refused",
      outcome: "refused",
      reason: "person_only",
    });
    answer(
      403,
      "person_only",
      "Only a person acts on a Coach finding: an agent can't.",
    );
    return true;
  }
  let body: unknown;
  try {
    body = JSON.parse(await d.readBody(req));
  } catch {
    body = null;
  }
  const b = body as Record<string, unknown> | null;
  if (
    !b ||
    typeof b !== "object" ||
    Array.isArray(b) ||
    Object.keys(b).some((k) => k !== "id" && (telling || k !== "allow")) ||
    !(b.allow === undefined || isStrings(b.allow)) ||
    typeof b.id !== "string" ||
    b.id.length === 0 ||
    b.id.length > 200
  ) {
    answer(400, "bad_body", 'Send { "id": "<finding id>" } and nothing else.');
    return true;
  }
  const id = b.id;
  const f = d.openFindings().find((x) => x.id === id);
  if (!f) {
    answer(404, "not_found", "No open Coach finding has that id.");
    return true;
  }
  if (telling) return tellAgent(req, res, f, d);
  const apply = coachApplyFor(
    f,
    d.projectExists,
    d.personaOf,
    (b.allow as string[] | undefined) ?? [],
  );
  if (!apply) {
    answer(404, "no_apply", "This finding has no change to apply.");
    return true;
  }
  const was = d.linkOf(id);
  if (asking.has(id) || (was && d.stateOf(was.approval) === "waiting")) {
    answer(
      409,
      "apply_waiting",
      "This finding's change is already waiting for a person's Allow.",
    );
    return true;
  }
  asking.add(id);
  try {
    return await askAndLink(req, res, f, apply, d);
  } finally {
    asking.delete(id);
  }
}

async function askAndLink(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  f: CoachFinding,
  apply: NonNullable<ReturnType<typeof coachApplyFor>>,
  d: CoachApplyDeps,
): Promise<boolean> {
  const id = f.id;
  const r = await d.ask(
    req,
    {
      action: apply.action,
      args: { ...apply.args },
      note: `Coach: ${apply.change}`,
    },
    { coach: coachAskFor(f, String(apply.args.id), d.lineOf?.(f.kind)) },
  );
  const approval = typeof r.body.id === "string" ? r.body.id : null;
  if (r.status !== 202 || r.body.ok !== true || !approval) {
    d.sendJson(res, r.body, r.status === 202 ? 500 : r.status);
    return true;
  }
  const at = new Date((d.now ?? Date.now)()).toISOString();
  d.link(id, approval, at, measureOf(f));
  d.audit(req, {
    verb: "coach-apply",
    detail: `Coach finding ${id}: Apply asked for a held write [${approval}]`,
  });
  d.sendJson(res, { ok: true, approval, state: d.stateOf(approval), at }, 202);
  return true;
}

async function tellAgent(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  f: CoachFinding,
  d: CoachApplyDeps,
): Promise<boolean> {
  if (!(await d.running(f.agent))) {
    d.sendJson(
      res,
      { ok: false, code: "not_running", error: `${f.agent} isn't running.` },
      409,
    );
    return true;
  }
  d.tell(f.agent, tellText(f));
  d.audit(req, {
    verb: "coach-tell",
    detail: `Coach finding ${f.id}: told ${f.agent}`,
  });
  d.sendJson(res, { ok: true }, 202);
  return true;
}
