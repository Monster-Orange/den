import type { ReadOffer } from "./hidden-paths.js";
import { AGENT_READ_ALLOW_ACTION } from "../agents/read-allow-held.js";
import type * as http from "http";
import type { ApplyLink, ReadAsk, ApplyState } from "./applies.js";
import {
  coachApplyFor,
  coachRelies,
  type CoachFinding,
  type PersonaOf,
} from "./findings.js";
import { measureOf } from "./improved.js";
import type { ApplyUndo, CoachUndo } from "./undo.js";
import type { AskedFolder, ReadsUndone } from "./undo-reads.js";
import { realPath } from "../agents/read-grants.js";
import type { CoachToldLog } from "./told.js";

export const COACH_APPLY_ROUTES = [
  "/api/coach/apply",
  "/api/coach/tell",
  "/api/coach/unapply",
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
      subagent_fork: { forks: e.fork_calls, calls: e.subagent_calls },
      polling: { n: e.polls_per_day },
      denials: { n: e.denials_per_day },
      ask_r12: { n: e.asks, pct: e.ask_r12_pass_pct },
      ask_wait: { n: e.ask_wait_min },
      msg_repeat: { n: e.sends_repeated },
      repeat_ask: { n: e.judged_yes },
      trivial_ask: { n: e.judged_yes },
      relay: { n: e.judged_yes },
    }[f.kind as "subagent_opus"] ?? {};
  const vars: Record<string, string | number> = { agent: f.agent };
  for (const [k, v] of Object.entries({ ...given, line }))
    if (typeof v === "number" && Number.isFinite(v)) vars[k] = v;
  return { finding: f.id, kind: f.kind, persona, vars };
}

const asking = new Set<string>();

const MAX_EDIT = 4000;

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

type CoachVerb = "coach-apply" | "coach-tell" | "coach-unapply";

export interface CoachApplyDeps {
  approve: (
    req: http.IncomingMessage,
  ) =>
    | { ok: true; session: string }
    | { ok: false; code: string; error: string };
  decide: (
    req: http.IncomingMessage,
    approval: string,
    session: string,
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  undo: CoachUndo;
  unlink: (id: string) => void;
  takeBackReads?: (id: string, link: ApplyLink) => Promise<ReadsUndone>;
  askedFor?: (approval: string, folder: AskedFolder) => void;
  sendJson: (res: http.ServerResponse, body: unknown, status?: number) => void;
  notAPerson: (req: http.IncomingMessage) => boolean;
  readBody: (req: http.IncomingMessage) => Promise<string>;
  audit: (
    req: http.IncomingMessage,
    e: {
      verb: CoachVerb;
      detail: string;
      outcome?: "refused";
      reason?: string;
    },
  ) => void;
  openFindings: () => CoachFinding[];
  linkOf: (id: string) => ApplyLink | null;
  readOffers?: (f: CoachFinding) => ReadOffer[];
  stateOf: (approval: string) => ApplyState;
  ask: (
    req: http.IncomingMessage,
    body: { action: string; args: Record<string, unknown>; note: string },
    opts: { coach: CoachAskBlock },
  ) => Promise<{ status: number; body: Record<string, unknown> }>;
  lineOf?: (kind: string) => number | undefined;
  link: (
    id: string,
    approval: string,
    at: string,
    was?: number,
    undo?: ApplyUndo,
    reads?: ReadAsk[],
  ) => void;
  personaOf?: PersonaOf;
  running: (agent: string) => Promise<boolean>;
  tell: (agent: string, text: string) => unknown;
  hold?: (agent: string, text: string) => Promise<string | null>;
  told?: CoachToldLog;
  projectExists?: (ws: string) => boolean;
  now?: () => number;
}

export async function handleCoachApplyRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: CoachApplyDeps,
): Promise<boolean> {
  const verb: CoachVerb | null =
    pathname === "/api/coach/tell"
      ? "coach-tell"
      : pathname === "/api/coach/unapply"
        ? "coach-unapply"
        : pathname === "/api/coach/apply"
          ? "coach-apply"
          : null;
  if (!verb) return false;
  const method = (req.method ?? "GET").toUpperCase();
  if (method !== "POST") {
    res.setHeader?.("Allow", "POST");
    d.sendJson(res, { ok: false, error: "use POST" }, 405);
    return true;
  }
  const answer = (status: number, code: string, error: string) =>
    d.sendJson(res, { ok: false, code, error }, status);
  const refuse = (code: string, error: string) => {
    d.audit(req, {
      verb,
      detail: `${verb} refused`,
      outcome: "refused",
      reason: code,
    });
    answer(403, code, error);
    return true;
  };
  if (d.notAPerson(req))
    return refuse(
      "person_only",
      "Only a person acts on a Coach finding: an agent can't.",
    );
  let session = "";
  if (verb !== "coach-tell") {
    const who = d.approve(req);
    if (!who.ok) return refuse(who.code, who.error);
    session = who.session;
  }
  let body: unknown;
  try {
    body = JSON.parse(await d.readBody(req));
  } catch {
    body = null;
  }
  const b = body as Record<string, unknown> | null;
  const extras =
    verb === "coach-apply" ? ["id", "allow", "add", "reads"] : ["id"];
  if (
    !b ||
    typeof b !== "object" ||
    Array.isArray(b) ||
    Object.keys(b).some((k) => !extras.includes(k)) ||
    !(b.allow === undefined || isStrings(b.allow)) ||
    !(b.reads === undefined || isStrings(b.reads)) ||
    !(
      b.add === undefined ||
      (typeof b.add === "string" && b.add.length <= MAX_EDIT)
    ) ||
    typeof b.id !== "string" ||
    b.id.length === 0 ||
    b.id.length > 200
  ) {
    answer(400, "bad_body", 'Send { "id": "<finding id>" } and nothing else.');
    return true;
  }
  const id = b.id;
  if (verb === "coach-unapply") return unapply(req, res, id, d);
  const f = d.openFindings().find((x) => x.id === id);
  if (!f) {
    answer(404, "not_found", "No open Coach finding has that id.");
    return true;
  }
  if (verb === "coach-tell") return tellAgent(req, res, f, d);
  const allow = (b.allow as string[] | undefined) ?? [];
  const apply = coachApplyFor(
    f,
    d.projectExists,
    d.personaOf,
    allow,
    b.add as string | undefined,
  );
  const wanted = (b.reads as string[] | undefined) ?? [];
  const offered = wanted.length && f.agent ? (d.readOffers?.(f) ?? []) : [];
  const reads = offered.filter((o) => wanted.includes(o.path));
  if (reads.length !== new Set(wanted).size) {
    answer(400, "bad_body", "Name only places this finding offers.");
    return true;
  }
  if (!apply && !reads.length) {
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
    return apply
      ? await applyNow(req, res, f, apply, session, d, allow, reads)
      : await readsOnly(req, res, f, d, reads);
  } finally {
    asking.delete(id);
  }
}

async function applyNow(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  f: CoachFinding,
  apply: NonNullable<ReturnType<typeof coachApplyFor>>,
  session: string,
  d: CoachApplyDeps,
  ticked: readonly string[],
  reads: readonly ReadOffer[],
): Promise<boolean> {
  const id = f.id;
  const persona = String(apply.args.id);
  const start = d.undo.start(persona, f.workspace);
  const relies = coachRelies(f, d.personaOf);
  const r = await d.ask(
    req,
    {
      action: apply.action,
      args: { ...apply.args },
      note: `Coach: ${apply.change}`,
    },
    { coach: coachAskFor(f, persona, d.lineOf?.(f.kind)) },
  );
  const approval = typeof r.body.id === "string" ? r.body.id : null;
  if (r.status !== 202 || r.body.ok !== true || !approval) {
    d.sendJson(res, r.body, r.status === 202 ? 500 : r.status);
    return true;
  }
  const at = new Date((d.now ?? Date.now)()).toISOString();
  const done = await d.decide(req, approval, session);
  if (!done.ok) {
    d.link(id, approval, at, measureOf(f));
    d.sendJson(
      res,
      { ok: false, code: "apply_failed", error: done.error },
      409,
    );
    return true;
  }
  const rules = (f.refused ?? [])
    .map((x) => x.rule)
    .filter((x): x is string => !!x && ticked.includes(x));
  const undo = d.undo.finish(start, f.agent, rules, relies);
  let asked: ReadAsk[] = [];
  try {
    asked = await askReads(req, f, d, reads);
  } finally {
    d.link(
      id,
      approval,
      at,
      measureOf(f),
      undo,
      ...(asked.length ? [asked] : []),
    );
  }
  d.audit(req, {
    verb: "coach-apply",
    detail: `Coach finding ${id}: applied [${approval}]`,
  });
  d.sendJson(res, { ok: true, approval, state: "applied", at });
  return true;
}

async function askReads(
  req: http.IncomingMessage,
  f: CoachFinding,
  d: CoachApplyDeps,
  reads: readonly ReadOffer[],
): Promise<ReadAsk[]> {
  const asked: ReadAsk[] = [];
  const coach = coachAskFor(f, f.agent!, d.lineOf?.(f.kind));
  for (const o of reads) {
    const r = await d.ask(
      req,
      {
        action: AGENT_READ_ALLOW_ACTION,
        args: {
          agent: f.agent!,
          project: f.workspace,
          path: o.path,
          ...(o.file ? { file: true } : {}),
        },
        note: `Coach: let ${f.agent} read ${o.shown}`,
      },
      { coach },
    );
    if (typeof r.body.id !== "string") continue;
    asked.push({ approval: r.body.id, path: o.shown });
    d.askedFor?.(r.body.id, {
      full: realPath(o.path),
      agent: f.agent!,
      workspace: f.workspace!,
    });
  }
  return asked;
}

async function readsOnly(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  f: CoachFinding,
  d: CoachApplyDeps,
  reads: readonly ReadOffer[],
): Promise<boolean> {
  const asked = await askReads(req, f, d, reads);
  if (!asked.length) {
    d.sendJson(res, { ok: false, code: "apply_failed" }, 409);
    return true;
  }
  const at = new Date((d.now ?? Date.now)()).toISOString();
  d.link(f.id, asked[0]!.approval, at, measureOf(f), undefined, asked);
  d.audit(req, {
    verb: "coach-apply",
    detail: `Coach finding ${f.id}: asked to read [${asked.map((a) => a.approval).join(", ")}]`,
  });
  d.sendJson(res, {
    ok: true,
    approval: asked[0]!.approval,
    state: "waiting",
    at,
  });
  return true;
}

async function unapply(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  id: string,
  d: CoachApplyDeps,
): Promise<boolean> {
  const link = d.linkOf(id);
  const fail = (status: number, code: string, error: string) => {
    d.sendJson(res, { ok: false, code, error }, status);
    return true;
  };
  if (!link || (!link.undo && !link.reads?.length))
    return fail(404, "no_undo", "That finding has nothing to undo.");
  if (link.undo && !d.undo.run(link.undo, id)) {
    if (!d.undo.lost?.(link.undo, id))
      return fail(
        409,
        "changed_since",
        "The persona changed since this was applied: edit it instead.",
      );
    d.sendJson(
      res,
      {
        ok: false,
        code: "cant_rebuild",
        error:
          "An older Den applied this and kept no copy of the persona: edit it instead.",
        ...d.undo.leftovers?.(link.undo, id),
      },
      409,
    );
    return true;
  }
  d.unlink(id);
  const reads = link.reads?.length
    ? await d.takeBackReads?.(id, link)
    : undefined;
  d.audit(req, {
    verb: "coach-unapply",
    detail: `Coach finding ${id}: undone [${link.approval}]`,
  });
  d.sendJson(res, { ok: true, ...(reads ? { reads } : {}) });
  return true;
}

async function tellAgent(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  f: CoachFinding,
  d: CoachApplyDeps,
): Promise<boolean> {
  const running = await d.running(f.agent);
  const refuse = (code: string, error: string, more: object = {}) => {
    d.sendJson(res, { ok: false, code, error, ...more }, 409);
    return true;
  };
  const at = d.told?.read()[f.id];
  if (at) return refuse("already_told", `${f.agent} already has this.`, { at });
  if (!running) {
    d.told?.mark(f.id, new Date(d.now?.() ?? Date.now()).toISOString());
    const line = await d.hold?.(f.agent, tellText(f))?.catch(() => null);
    if (!line) {
      d.told?.unmark(f.id);
      return refuse("not_running", `${f.agent} isn't running.`);
    }
    d.told?.wait(f.id, line);
    d.audit(req, {
      verb: "coach-tell",
      detail: `Coach finding ${f.id}: kept for ${f.agent}'s next start`,
    });
    d.sendJson(res, { ok: true, held: true }, 202);
    return true;
  }
  d.told?.mark(f.id, new Date(d.now?.() ?? Date.now()).toISOString());
  const forget = () => d.told?.unmark(f.id);
  void new Promise((ok) => ok(d.tell(f.agent, tellText(f)))).then(
    (r) => r === "told" || forget(),
    forget,
  );
  d.audit(req, {
    verb: "coach-tell",
    detail: `Coach finding ${f.id}: told ${f.agent}`,
  });
  d.sendJson(res, { ok: true }, 202);
  return true;
}
