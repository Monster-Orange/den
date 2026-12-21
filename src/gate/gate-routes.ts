import { line, reviewLines } from "../approvals/review-lines.js";
import type * as http from "http";
import {
  expectedEnd,
  expectedStart,
  type GateEntry,
} from "./rules.js";
import {
  RUNNER_NAME_RE,
  type RunnerTokens,
} from "./runner-tokens.js";
import {
  boxCouldServe,
  checkBox,
  type GateBox,
} from "./boxes.js";
import {
  browserSlotCheckOn,
  browserSlotRefusal,
} from "./browser-container.js";
import { product } from "../shared/product.js";
import {
  GateFullError,
  GateLockBusy,
  gateRefusal,
  GateSharedFolder,
  GatePriorityRefused,
  gateLocked,
  type GateStore,
} from "./store.js";
import {
  checkRunnerEntry,
  type RunnerEntry,
} from "./runner-entries.js";
import { gateView } from "./view.js";
import { recordAction } from "../logs-audit/audit.js";
import type { AskedBy } from "../approvals/approvals.js";
import type { HeldOp } from "../approvals/held-actions.js";
import { isPersonal } from "../shared/agents/sandbox-rollout.js";
import { readBodyCapped, sendJson } from "../ui/server/http-helpers.js";
import {
  agentPrincipalOf,
  auditActorOf,
  principalOf,
  runnerPrincipalOf,
  testPersonOf,
} from "../sign-in/request-guard.js";

export const GATE_PATHS = [
  "/api/gate-slots",
  "/api/gate-slots/end",
  "/api/gate-slots/ask",
  "/api/gate-slots/renew",
  "/api/gate-slots/release",
  "/api/gate-slots/runners",
  "/api/gate-slots/runners/revoke",
  "/api/gate-slots/boxes",
  "/api/gate-slots/boxes/remove",
  "/api/gate-slots/boxes/enable",
  "/api/gate-slots/runner-entries",
  "/api/gate-slots/runner-entries/remove",
] as const;

export const isGatePath = (p: string) =>
  (GATE_PATHS as readonly string[]).includes(p);

export interface GateRouteDeps {
  store: () => GateStore;
  title: string;
  audit?: typeof recordAction;
  runners?: () => RunnerTokens;
  pollMs?: number;
  lockWait?: { waitMs?: number; stepMs?: number };
}

const lockOf =
  (d: Pick<GateRouteDeps, "lockWait">) =>
  <T>(fn: () => T): Promise<T> =>
    gateLocked(fn, d.lockWait);

const BODY_MAX = 4096;

async function bodyOf(
  req: http.IncomingMessage,
): Promise<Record<string, unknown> | null> {
  try {
    const raw = await readBodyCapped(req, BODY_MAX);
    if (raw === null) return null;
    const v: unknown = JSON.parse(raw || "{}");
    return v && typeof v === "object" && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

const TOO_BIG = { ok: false, error: `the body is at most ${BODY_MAX} bytes` };

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;

const ASKING = new Map<string, number>();

export function revokeRunner(
  d: Pick<GateRouteDeps, "store" | "runners">,
  id: unknown,
) {
  const v = d.runners?.().revoke(id) ?? null;
  if (v) {
    const store = d.store();
    try {
      store.takeBackToken(v.id);
    } catch (e) {
      if (!(e instanceof GateLockBusy)) throw e;
      void gateLocked(() => store.takeBackToken(v.id)).catch(() => {});
    }
  }
  return v;
}

const REVOKED = {
  ok: false,
  code: "token_revoked",
  error: "This runner token was revoked. Ask the person for a new one.",
};

const tokenLive = (d: GateRouteDeps, id: string) =>
  d.runners ? d.runners().live(id) : true;

const LOOKS_PER_RENEW = 5;

function standing(store: GateStore, e: GateEntry): Record<string, unknown> {
  const all = store.list();
  const s = store.settings();
  const now = all.find((x) => x.id === e.id) ?? e;
  return {
    ok: true,
    id: now.id,
    kind: now.kind,
    granted: !!now.grantedAt,
    place: store.place(now.id),
    ...(now.grantedAt
      ? { expected_end: new Date(expectedEnd(now)).toISOString() }
      : {
          expected_start: new Date(
            expectedStart(all, now.id, Date.now(), s),
          ).toISOString(),
        }),
    ...(now.remote ? { lease_until: now.remote.leaseUntil } : {}),
    ...(now.box ? { box: now.box } : {}),
    renew_seconds: s.remoteRenewSeconds,
    lapse_seconds: s.remoteLapseSeconds,
  };
}

const NO_SLOT = {
  ok: false,
  code: "no_slot",
  error:
    "No such slot for this runner: it was released, ended early, or its lease lapsed. Ask again.",
};

async function askAndWait(
  res: http.ServerResponse,
  d: GateRouteDeps,
  store: GateStore,
  runner: { id: string; name: string },
  a: {
    kind: "browser" | "cpu";
    label: string;
    est: number;
    waitMs: number;
    reason?: string;
    where?: string;
    browserEndpoint?: string;
    boxesOnly?: boolean;
  },
): Promise<void> {
  let e: GateEntry | null;
  try {
    e = await lockOf(d)(() =>
      store.askRemote({
        kind: a.kind,
        who: `${d.title} · runner ${runner.name}`,
        label: a.label,
        estimateMin: a.est,
        runner: runner.name,
        tokenId: runner.id,
        ...(a.reason !== undefined ? { priority: { reason: a.reason } } : {}),
        ...(a.where ? { where: a.where } : {}),
        ...(a.browserEndpoint ? { browserEndpoint: a.browserEndpoint } : {}),
        ...(a.boxesOnly ? { boxesOnly: true } : {}),
      }),
    );
  } catch (err) {
    if (err instanceof GatePriorityRefused)
      return sendJson(
        res,
        { ok: false, code: "priority_refused", error: err.message },
        403,
      );
    if (err instanceof GateFullError)
      return sendJson(
        res,
        { ok: false, code: "too_many_slots", error: err.message },
        429,
      );
    throw err;
  }
  const until = Date.now() + a.waitMs;
  let closed = false;
  res.on("close", () => (closed = true));
  let looks = 0;
  const boxes = !!a.where && a.where !== "local";
  if (boxes && !e.grantedAt) {
    await store.checkBoxes();
    e = store.peek(e.id) ?? e;
  }
  while (e && !e.grantedAt && Date.now() < until && !closed) {
    await new Promise((r) => setTimeout(r, d.pollMs ?? 1000));
    if (closed || !tokenLive(d, runner.id)) break;
    if (boxes) await store.checkBoxes();
    looks++;
    e =
      looks % LOOKS_PER_RENEW === 0
        ? await lockOf(d)(() => store.renew(e!.id, runner.id))
        : (store.peek(e.id) ??
          (await lockOf(d)(() => store.renew(e!.id, runner.id))));
  }
  if (!tokenLive(d, runner.id)) {
    await lockOf(d)(() => store.takeBackToken(runner.id));
    if (!closed) sendJson(res, REVOKED, 401);
    return;
  }
  if (closed) {
    if (e) await lockOf(d)(() => store.releaseRemote(e!.id, runner.id));
    return;
  }
  if (!e) return sendJson(res, NO_SLOT, 410);
  const now = await lockOf(d)(() => store.renew(e!.id, runner.id));
  if (!now) return sendJson(res, NO_SLOT, 410);
  return sendJson(res, await lockOf(d)(() => standing(store, now)));
}

async function handleRunnerRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: GateRouteDeps,
): Promise<void> {
  if (req.method !== "POST")
    return sendJson(res, { ok: false, error: "POST only" }, 405);
  const runner = runnerPrincipalOf(req);
  if (!runner)
    return sendJson(
      res,
      {
        ok: false,
        code: "runner_only",
        error:
          "These routes take a gate runner token. On this machine, use `gate run`.",
      },
      403,
    );
  const store = d.store();
  const body = await bodyOf(req);
  if (!body) return sendJson(res, TOO_BIG, 400);
  if (pathname === "/api/gate-slots/ask") {
    const kind = body.kind;
    if (kind !== "browser" && kind !== "cpu")
      return sendJson(res, { ok: false, error: "kind is browser or cpu" }, 400);
    const est = body.estimate_minutes;
    if (
      typeof est !== "number" ||
      !Number.isFinite(est) ||
      est <= 0 ||
      est > 24 * 60
    )
      return sendJson(
        res,
        {
          ok: false,
          error:
            "estimate_minutes is a number of minutes, above 0, at most 1440",
        },
        400,
      );
    const label =
      typeof body.label === "string" && body.label.trim()
        ? body.label
            .replace(/\s+/g, " ")
            .replace(CONTROL, "")
            .trim()
            .slice(0, 120) || "CI job"
        : "CI job";
    let reason: string | undefined;
    if (body.priority !== undefined) {
      if (body.priority !== "release")
        return sendJson(
          res,
          { ok: false, error: 'priority is "release", or left out' },
          400,
        );
      reason =
        typeof body.reason === "string"
          ? body.reason.replace(/\s+/g, " ").replace(CONTROL, "").trim()
          : "";
      if (!reason)
        return sendJson(
          res,
          {
            ok: false,
            code: "reason_required",
            error:
              "priority release needs a reason: who waits on this run, and why",
          },
          400,
        );
    }
    const waitRaw = body.wait_seconds ?? 20;
    if (typeof waitRaw !== "number" || !Number.isFinite(waitRaw) || waitRaw < 0)
      return sendJson(
        res,
        { ok: false, error: "wait_seconds is a number of seconds, 0 or more" },
        400,
      );
    const where = body.where;
    if (
      where !== undefined &&
      !(
        where === "any" ||
        where === "local" ||
        (typeof where === "string" &&
          store.boxes().some((b) => b.name === where))
      )
    )
      return sendJson(
        res,
        {
          ok: false,
          error: "where is any, local, or the name of a test box set here",
        },
        400,
      );
    if (where !== undefined && kind !== "browser")
      return sendJson(
        res,
        { ok: false, error: "where goes with kind browser" },
        400,
      );
    const rawEndpoint = body.browser_endpoint ?? body.browserEndpoint;
    const endpoint =
      rawEndpoint === undefined ? undefined : String(rawEndpoint).trim();
    const verdict = await browserSlotCheckOn(store, {
      kind,
      ...(endpoint !== undefined ? { endpoint } : {}),
      ...(typeof where === "string" ? { where } : {}),
      ...(where === "any"
        ? { boxCouldServe: boxCouldServe(store.boxes(), undefined) }
        : {}),
    });
    if (!verdict.ok)
      return sendJson(
        res,
        {
          ok: false,
          code: verdict.code,
          error: browserSlotRefusal(verdict, {
            lang: "en",
            surface: "field",
            cli: product().cli,
            ...(endpoint !== undefined ? { value: endpoint } : {}),
          }),
        },
        400,
      );
    const waitMs =
      Math.min(waitRaw, store.settings().remoteLapseSeconds) * 1000;
    const s = store.settings();
    const asking = ASKING.get(runner.id) ?? 0;
    if (asking >= s.remoteMaxAsks)
      return sendJson(
        res,
        {
          ok: false,
          code: "too_many_asks",
          error: `this runner has ${s.remoteMaxAsks} asks waiting already; wait for one to answer, or raise the limit in Settings`,
        },
        429,
      );
    ASKING.set(runner.id, asking + 1);
    try {
      return await askAndWait(res, d, store, runner, {
        kind,
        label,
        est,
        waitMs,
        ...(reason !== undefined ? { reason } : {}),
        ...(typeof where === "string" ? { where } : {}),
        ...(verdict.declared ? { browserEndpoint: verdict.declared } : {}),
        ...(verdict.boxesOnly ? { boxesOnly: true } : {}),
      });
    } finally {
      const n = (ASKING.get(runner.id) ?? 1) - 1;
      if (n > 0) ASKING.set(runner.id, n);
      else ASKING.delete(runner.id);
    }
  }
  const id = typeof body.id === "string" ? body.id : "";
  if (!/^[a-z0-9-]{1,64}$/.test(id))
    return sendJson(res, { ok: false, error: "give the slot's id" }, 400);
  if (pathname === "/api/gate-slots/renew") {
    const e = await lockOf(d)(() => store.renew(id, runner.id));
    if (!e) return sendJson(res, NO_SLOT, 404);
    return sendJson(res, await lockOf(d)(() => standing(store, e)));
  }
  if (!(await lockOf(d)(() => store.releaseRemote(id, runner.id))))
    return sendJson(res, NO_SLOT, 404);
  return sendJson(res, { ok: true, released: true });
}

async function handleRunnerTokens(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: GateRouteDeps,
): Promise<void> {
  if (agentPrincipalOf(req) || auditActorOf(req) || runnerPrincipalOf(req))
    return sendJson(
      res,
      {
        ok: false,
        code: "person_only",
        error: "only a person lists or revokes runner tokens",
      },
      403,
    );
  if (!principalOf(req)?.startsWith("person:"))
    return sendJson(
      res,
      {
        ok: false,
        code: "signin_required",
        error: "sign in to see the runner tokens",
      },
      401,
    );
  if (!d.runners)
    return sendJson(res, { ok: false, error: "no runner tokens here" }, 404);
  if (pathname === "/api/gate-slots/runners") {
    if (req.method !== "GET")
      return sendJson(res, { ok: false, error: "GET only" }, 405);
    return sendJson(res, { ok: true, runners: d.runners().list() });
  }
  if (req.method !== "POST")
    return sendJson(res, { ok: false, error: "POST only" }, 405);
  const body = await bodyOf(req);
  const v = revokeRunner(d, body?.id);
  if (!v)
    return sendJson(res, { ok: false, error: "no such runner token" }, 404);
  (d.audit ?? recordAction)(
    null,
    {
      verb: "gate-runner",
      detail: `runner token ${v.id} (${v.name}) revoked`,
    },
    principalOf(req),
  );
  return sendJson(res, { ok: true, runners: d.runners().list() });
}

async function handleBoxes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: GateRouteDeps,
): Promise<void> {
  if (agentPrincipalOf(req) || auditActorOf(req) || runnerPrincipalOf(req))
    return sendJson(
      res,
      {
        ok: false,
        code: "person_only",
        error: "only a person lists or changes the test boxes",
      },
      403,
    );
  if (!principalOf(req)?.startsWith("person:"))
    return sendJson(
      res,
      {
        ok: false,
        code: "signin_required",
        error: "sign in to see the test boxes",
      },
      401,
    );
  const store = d.store();
  if (pathname === "/api/gate-slots/boxes" && req.method === "GET")
    return sendJson(res, { ok: true, boxes: store.boxes() });
  if (req.method !== "POST")
    return sendJson(res, { ok: false, error: "POST only" }, 405);
  const body = await bodyOf(req);
  if (!body) return sendJson(res, TOO_BIG, 400);
  const audit = (detail: string) =>
    (d.audit ?? recordAction)(
      null,
      { verb: "gate-box", detail },
      principalOf(req),
    );
  if (pathname === "/api/gate-slots/boxes") {
    const c = checkBox(body.box);
    if (!c.ok) return sendJson(res, { ok: false, error: c.error }, 400);
    await lockOf(d)(() => setTestBox(store, c.box, audit));
    return sendJson(res, { ok: true, boxes: store.boxes() });
  }
  const name = typeof body.name === "string" ? body.name : "";
  if (pathname === "/api/gate-slots/boxes/enable") {
    if (typeof body.enabled !== "boolean")
      return sendJson(
        res,
        { ok: false, error: "enabled is true or false" },
        400,
      );
    const on = body.enabled;
    if (!(await lockOf(d)(() => store.setBoxEnabled(name, on))))
      return sendJson(res, { ok: false, error: "no such test box" }, 404);
    audit(`test box ${name} turned ${body.enabled ? "on" : "off"}`);
    return sendJson(res, { ok: true, boxes: store.boxes() });
  }
  if (!(await lockOf(d)(() => removeTestBox(store, name, audit))))
    return sendJson(res, { ok: false, error: "no such test box" }, 404);
  return sendJson(res, { ok: true, boxes: store.boxes() });
}

async function handleRunnerEntries(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: GateRouteDeps,
): Promise<void> {
  if (agentPrincipalOf(req) || auditActorOf(req) || runnerPrincipalOf(req))
    return sendJson(
      res,
      {
        ok: false,
        code: "person_only",
        error:
          "only a person lists or changes the runner entries here; an agent asks with gate_runner_entry_set",
      },
      403,
    );
  if (!principalOf(req)?.startsWith("person:"))
    return sendJson(
      res,
      {
        ok: false,
        code: "signin_required",
        error: "sign in to see the runner entries",
      },
      401,
    );
  const store = d.store();
  const view = () => ({
    ok: true,
    entries: store.runnerEntries(),
    boxes: store.boxes().map((b) => b.name),
  });
  if (pathname === "/api/gate-slots/runner-entries" && req.method === "GET")
    return sendJson(res, view());
  if (req.method !== "POST")
    return sendJson(res, { ok: false, error: "POST only" }, 405);
  if (testPersonOf(req))
    return sendJson(
      res,
      {
        ok: false,
        code: "person_only",
        error: "the test person can't change the runner entries",
      },
      403,
    );
  const body = await bodyOf(req);
  if (!body) return sendJson(res, TOO_BIG, 400);
  const audit = (detail: string) =>
    (d.audit ?? recordAction)(
      null,
      { verb: "gate-runner-entry", detail },
      principalOf(req),
    );
  if (pathname === "/api/gate-slots/runner-entries") {
    let e: RunnerEntry;
    try {
      e = store.setRunnerEntry(body.entry);
    } catch (err) {
      if (err instanceof GateSharedFolder) throw err;
      return sendJson(res, { ok: false, error: (err as Error).message }, 400);
    }
    audit(`runner entry ${e.repo} on ${e.box} set (${entryWords(e)})`);
    return sendJson(res, view());
  }
  const repo = typeof body.repo === "string" ? body.repo : "";
  const box = typeof body.box === "string" ? body.box : "";
  if (!store.removeRunnerEntry(repo, box))
    return sendJson(res, { ok: false, error: "no such runner entry" }, 404);
  audit(`runner entry ${repo} on ${box} removed`);
  return sendJson(res, view());
}

function entryWords(e: RunnerEntry): string {
  return `${e.heavy ? "heavy" : "light"}, ${e.slots} at a time, labels ${e.labels.join(",")}, routing variable ${e.routing_variable}, owner ${e.owner}`;
}

export function gateRunnerEntryOp(d: {
  store: () => GateStore;
  audit?: typeof recordAction;
}): HeldOp {
  return {
    check(a) {
      const c = checkRunnerEntry(a);
      if (!c.ok) return { ok: false, error: c.error };
      const e = c.entry;
      if (
        !d
          .store()
          .boxes()
          .some((b) => b.name === e.box)
      )
        return {
          ok: false,
          error: `no test box ${e.box}: a person sets the box first (Settings, Test boxes)`,
        };
      const had = d
        .store()
        .runnerEntries()
        .some(
          (x) =>
            x.repo.toLowerCase() === e.repo.toLowerCase() && x.box === e.box,
        );
      const repo = e.repo;
      const box = e.box;
      const n = String(e.slots);
      const labels = e.labels.join(", ");
      const variable = e.routing_variable;
      const owner = e.owner;
      return {
        ok: true,
        personOnly: true,
        args: { ...e },
        summary: `let ${e.repo}'s CI jobs run on the test box ${e.box}`,
        params: { repo: e.repo, box: e.box },
        ...reviewLines([
          had
            ? line(
                `Changes the entry that lets ${repo}'s CI jobs with the labels ${labels} run on the test box ${box}, at most ${n} at a time.`,
                "ap.det.gate_runner_entry_set.change",
                { repo, labels, box, n },
              )
            : line(
                `Lets ${repo}'s CI jobs with the labels ${labels} run on the test box ${box}, at most ${n} at a time.`,
                "ap.det.gate_runner_entry_set.reach",
                { repo, labels, box, n },
              ),
          e.heavy
            ? line(
                `Each job takes one of ${box}'s gate slots, so it never runs beside another heavy job there.`,
                "ap.det.gate_runner_entry_set.heavy",
                { box },
              )
            : line(
                `Its jobs are light: they take no gate slot on ${box}.`,
                "ap.det.gate_runner_entry_set.light",
                { box },
              ),
          line(
            `The repo variable ${variable} sends its jobs to the box, or back to hosted runners. ${owner} answers for it.`,
            "ap.det.gate_runner_entry_set.route",
            { variable, owner },
          ),
          line(
            `Box runners start only for a private repo: if ${repo} is public, none starts unless a person allows public repos for this project.`,
            "ap.det.gate_runner_entry_set.private",
            { repo },
          ),
          line(
            "You can remove it any time in Settings, under CI runner entries.",
            "ap.det.gate_runner_entry_set.remove",
          ),
        ]),
      };
    },
    run(a, asked) {
      let e: RunnerEntry;
      try {
        e = d.store().setRunnerEntry(a);
      } catch (err) {
        return Promise.resolve(gateRefusal(err));
      }
      (d.audit ?? recordAction)(null, {
        verb: "gate-runner-entry",
        detail: `runner entry ${e.repo} on ${e.box} set (${entryWords(e)}); asked by ${asked?.agent ? `agent:${asked.agent}` : "a person"}, allowed by ${asked?.decidedBy ?? "the person"}`,
      });
      return Promise.resolve({ ok: true, entry: e });
    },
  };
}

export function gateRunnerTokenOp(d: {
  runners: () => RunnerTokens;
  audit?: typeof recordAction;
}): HeldOp {
  return {
    check(a, who) {
      const name = typeof a.name === "string" ? a.name.trim() : "";
      if (!RUNNER_NAME_RE.test(name))
        return {
          ok: false,
          error:
            "give name: the CI runner's name (letters, digits, dot, dash or underscore; at most 64)",
        };
      if (d.runners().named(name))
        return {
          ok: false,
          error: `the runner ${name} has a token already: revoke it in Settings first`,
        };
      const asker = who?.agent ?? "";
      return {
        ok: true,
        personOnly: true,
        args: { name },
        summary: `make a gate-only token for the CI runner "${name}"`,
        params: { name },
        ...reviewLines([
          line(
            `Makes a token for the CI runner ${name}. It can only ask for, renew and give back gate slots on this machine: nothing else in Den.`,
            "ap.det.gate_runner_token_create.reach",
            { name },
          ),
          asker
            ? line(
                `The token goes once to ${asker}, the agent that asked, and is never shown again. Den keeps only its hash.`,
                "ap.det.gate_runner_token_create.onceAgent",
                { agent: asker },
              )
            : line(
                "The token goes once to whoever asked, and is never shown again. Den keeps only its hash.",
                "ap.det.gate_runner_token_create.once",
              ),
          line(
            "You can revoke it any time in Settings, under CI runner tokens.",
            "ap.det.gate_runner_token_create.revoke",
          ),
        ]),
      };
    },
    run(a, asked) {
      let made: ReturnType<RunnerTokens["create"]>;
      try {
        made = d.runners().create(String(a.name));
      } catch (e) {
        return Promise.resolve({ ok: false, error: (e as Error).message });
      }
      const { token, view } = made;
      (d.audit ?? recordAction)(null, {
        verb: "gate-runner",
        detail: `runner token ${view.id} made for ${view.name}; asked by ${asked?.agent ? `agent:${asked.agent}` : "a person"}, allowed by ${asked?.decidedBy ?? "the person"}`,
      });
      return Promise.resolve({ ok: true, ...view, forAsker: { token } });
    },
  };
}

export async function handleGateRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: GateRouteDeps,
): Promise<void> {
  try {
    await gateRoute(req, res, pathname, d);
  } catch (e) {
    if (e instanceof GateSharedFolder && !res.headersSent)
      return sendJson(res, gateRefusal(e), 409);
    if (!(e instanceof GateLockBusy) || res.headersSent) throw e;
    res.setHeader("Retry-After", "1");
    sendJson(
      res,
      {
        ok: false,
        code: "gate_lock_busy",
        error:
          "The gate slots are busy (another run holds their lock). Try again.",
      },
      503,
    );
  }
}

async function gateRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: GateRouteDeps,
): Promise<void> {
  if (
    pathname === "/api/gate-slots/ask" ||
    pathname === "/api/gate-slots/renew" ||
    pathname === "/api/gate-slots/release"
  )
    return handleRunnerRoute(req, res, pathname, d);
  if (
    pathname === "/api/gate-slots/runners" ||
    pathname === "/api/gate-slots/runners/revoke"
  )
    return handleRunnerTokens(req, res, pathname, d);
  if (
    pathname === "/api/gate-slots/boxes" ||
    pathname === "/api/gate-slots/boxes/remove" ||
    pathname === "/api/gate-slots/boxes/enable"
  )
    return handleBoxes(req, res, pathname, d);
  if (
    pathname === "/api/gate-slots/runner-entries" ||
    pathname === "/api/gate-slots/runner-entries/remove"
  )
    return handleRunnerEntries(req, res, pathname, d);
  if (pathname === "/api/gate-slots") {
    if (req.method !== "GET")
      return sendJson(res, { ok: false, error: "GET only" }, 405);
    return sendJson(res, await lockOf(d)(() => gateView(d.store())));
  }
  if (pathname !== "/api/gate-slots/end")
    return sendJson(res, { ok: false, error: "no such route" }, 404);
  if (req.method !== "POST")
    return sendJson(res, { ok: false, error: "POST only" }, 405);
  if (agentPrincipalOf(req) || auditActorOf(req))
    return sendJson(
      res,
      {
        ok: false,
        code: "person_only",
        error: "only a person can end a slot early",
      },
      403,
    );
  const body = await bodyOf(req);
  const id = typeof body?.id === "string" ? body.id : "";
  if (!/^[a-z0-9-]{1,64}$/.test(id))
    return sendJson(res, { ok: false, error: "give the slot's id" }, 400);
  const by = `${d.title} · ${principalOf(req) ?? "a person in the browser"}`;
  const row = await lockOf(d)(() => d.store().endEarly(id, by));
  if (!row) return sendJson(res, { ok: false, error: "no such slot" }, 404);
  (d.audit ?? recordAction)(
    null,
    {
      verb: "gate-end",
      detail: `ended gate slot ${row.id} (${row.label}; ${row.who}) early; slot log ${d.store().eventsFile} at ${row.at}`,
    },
    principalOf(req),
  );
  return sendJson(res, {
    ok: true,
    slots: (await lockOf(d)(() => gateView(d.store()))).slots,
  });
}

export function setTestBox(
  store: GateStore,
  box: GateBox,
  audit: (detail: string) => void,
  by = "",
): GateBox {
  const set = store.setBox(box);
  audit(`test box ${set.name} set (${set.browser_slots} browser slots)${by}`);
  return set;
}

export function removeTestBox(
  store: GateStore,
  name: string,
  audit: (detail: string) => void,
  by = "",
): boolean {
  if (!store.removeBox(name)) return false;
  audit(`test box ${name} removed${by}`);
  return true;
}

const BOX_CARD_FIELDS: readonly [keyof GateBox, string][] = [
  ["ssh", "ssh"],
  ["ssh_port", "ssh_port"],
  ["ssh_identity", "ssh_identity"],
  ["playwright", "playwright"],
  ["browser_slots", "slots"],
  ["hold_file", "hold_file"],
  ["time_scale", "time_scale"],
  ["playwright_version", "playwright_version"],
  ["min_free_mem_mb", "min_free_mem_mb"],
  ["playwright_endpoints", "playwright_endpoints"],
];

const BOX_CARD_WORDS: Record<string, string> = {
  ssh: "SSH",
  ssh_port: "SSH port",
  ssh_identity: "SSH key file",
  playwright: "Playwright address",
  slots: "Browser slots",
  hold_file: "Hold file",
  time_scale: "Time scale",
  playwright_version: "Playwright version",
  min_free_mem_mb: "Least free memory (MB)",
  playwright_endpoints: "Playwright by version",
};

const UNSET = "—";

const endpointsText = (m: Record<string, string>) =>
  Object.entries(m)
    .map(([v, ws]) => `${v} → ${ws}`)
    .join(", ");

export function gateBoxOps(d: {
  store: () => GateStore;
  audit?: typeof recordAction;
  personal?: () => boolean;
}): { set: HeldOp; remove: HeldOp } {
  const audit = (detail: string) =>
    (d.audit ?? recordAction)(null, { verb: "gate-box", detail });
  const by = (asked?: AskedBy) =>
    `; asked by ${asked?.agent ? `agent:${asked.agent}` : "a person"}, allowed by ${asked?.decidedBy ?? "the person"}`;
  const set: HeldOp = {
    check(a) {
      const c = checkBox(a.box);
      if (!c.ok) return { ok: false, error: c.error };
      const b = c.box;
      const replaces = d
        .store()
        .boxes()
        .some((x) => x.name === b.name);
      const shown = (k: keyof GateBox) =>
        b[k] === undefined
          ? UNSET
          : k === "playwright_endpoints"
            ? endpointsText(b.playwright_endpoints!)
            : String(b[k]);
      return {
        ok: true,
        personOnly: true,
        args: { box: b },
        summary: `${replaces ? "replace" : "add"} the test box "${b.name}"`,
        params: { name: b.name, ...(replaces ? {} : { isNew: "1" }) },
        details: [
          replaces
            ? `Replaces the test box ${b.name} with these settings. Its browser slots take gate runs from agents.`
            : `Adds the test box ${b.name}. Its browser slots take gate runs from agents.`,
          ...BOX_CARD_FIELDS.map(
            ([k, w]) => `${BOX_CARD_WORDS[w]}: ${shown(k)}`,
          ),
        ],
        detailKeys: [
          {
            key: replaces
              ? "ap.det.gate_box_set.replaces"
              : "ap.det.gate_box_set.adds",
            vars: { name: b.name },
          },
          ...BOX_CARD_FIELDS.map(([k, w]) => ({
            key: `ap.det.gate_box_set.${w}`,
            vars: { v: shown(k) },
          })),
        ],
      };
    },
    async run(a, asked) {
      try {
        const c = checkBox(a.box);
        if (!c.ok) return { ok: false, error: c.error };
        const b = await gateLocked(() =>
          setTestBox(d.store(), c.box, audit, by(asked)),
        );
        return { ok: true, box: b };
      } catch (e) {
        return gateRefusal(e);
      }
    },
  };
  const remove: HeldOp = {
    check(a) {
      const name = typeof a.name === "string" ? a.name.trim() : "";
      if (!name) return { ok: false, error: "give name: the test box's name" };
      if (
        !d
          .store()
          .boxes()
          .some((b) => b.name === name)
      )
        return { ok: false, error: `no test box ${name}` };
      return {
        ok: true,
        ...(isPersonal(d.personal) ? {} : { personOnly: true as const }),
        args: { name },
        summary: `remove the test box "${name}"`,
        params: { name },
        ...reviewLines([
          line(
            `Removes the test box ${name}. Runs on it now finish; no new run goes there.`,
            "ap.det.gate_box_remove.what",
            { name },
          ),
        ]),
      };
    },
    async run(a, asked) {
      const name = String(a.name);
      try {
        return (await gateLocked(() =>
          removeTestBox(d.store(), name, audit, by(asked)),
        ))
          ? { ok: true, name }
          : { ok: false, error: `no test box ${name}` };
      } catch (e) {
        return gateRefusal(e);
      }
    },
  };
  return { set, remove };
}
