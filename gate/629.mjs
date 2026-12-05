const hubBlind = (d) => d != null && d.ack == null && d.acked === true;

export const issue = 629;
export const clauses = [
  "after a restart, Den's note to its agent is not typed while the agent shows a dialog for its person; the bell says the note waits, the agent's waiting row stays, and the note is typed once the dialog is answered",
  "a Hub comment for an agent is not typed while it shows a dialog for its person",
  "the tools note is not typed while the agent shows a dialog for its person",
  "a message from the page to an agent showing a dialog for its person answers 409 dialog_open and types nothing",
];
export const timeoutMs = 420000;

const SERVER = "server";
const SAY = "gate-629-say";
const HUB = "gate-629-hub";
const HUB_WS = "proj-gate";
const HUB_QUIET_MS = 20000;
const DIALOG_MS = 10000;
const NO_DIALOG = `the dialog never came up: no waiting mark in the bell within ${DIALOG_MS} ms (the stub mid-turn?)`;
const HELD = "record:den-back-note-held";
const WAIT_S = 10;
const MARGIN_MS = 20000;
const PROBE = "gate 629 probe: a message from the page";
const PROMPT = "\\u001b[2J\\u001b[H> ";

const parse = (b) => {
  if (b && typeof b === "object") return b;
  try {
    return JSON.parse(b);
  } catch {
    return null;
  }
};

const answering = async (ctx) => {
  try {
    return Array.isArray((await ctx.api("/api/notifications"))?.groups);
  } catch {
    return false;
  }
};

async function bellOf(ctx, id) {
  const n = await ctx.api("/api/notifications").catch(() => ({}));
  const subjects = [
    ...(n?.groups ?? []),
    ...(n?.updates?.groups ?? []),
    ...(n?.older?.groups ?? []),
  ].flatMap((g) => g?.subjects ?? []);
  const items = (s) =>
    subjects.filter((x) => x?.subject === s).flatMap((x) => x?.items ?? []);
  return {
    held: items(HELD).length > 0,
    waitingRow: items(`agent:${id}`).some((i) => i?.kind === "waiting"),
    live: (n?.waiting ?? []).some((w) => w?.agent === id),
  };
}

async function typedOf(a, since) {
  try {
    const rows = await a.typed({ since });
    if (!Array.isArray(rows)) return null;
    return rows.map((x) => `${x?.text ?? ""}${x?.enter ? "\\r" : ""}`).join("");
  } catch {
    return null;
  }
}

const recordOf = (ctx, id) => parse(ctx.readBed(`state:agents/${id}.json`));

async function raise(ctx, a, id) {
  a.permissionRequest("Bash", { command: "npm test" });
  return ctx.until(async () => (await bellOf(ctx, id)).waitingRow, DIALOG_MS);
}

const hubName = () =>
  `${HUB}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const server = (ctx) => ctx.agent(SERVER, { workspace: "den-server" });

export async function setup(ctx) {
  const s = {};
  const set = await ctx.api("/api/settings").catch(() => null);
  s.selfUpdateWas = set?.server_agent_self_update ?? null;
  try {
    s.serverWasRunning = server(ctx).state() === "running";
  } catch {
    s.serverWasRunning = null;
  }
  s.yml = ctx.userYml({ ui: { restart_wait_seconds: WAIT_S } });
  const b = ctx.agent(SAY);
  s.sayStart = b.start("tester")?.code ?? null;
  s.sayRunningMs = await b.running(30000);
  if (ctx.hub) {
    s.hub = hubName();
    const h = ctx.agent(s.hub, { workspace: HUB_WS });
    s.hubStart = h.start("tester")?.code ?? null;
    s.hubRunningMs = await h.running(30000);
  }
  await ctx.sleep(2500);
  return s;
}

async function restartNote(ctx) {
  const a = server(ctx);
  const r = {};
  const set = await ctx.api("/api/settings").catch(() => null);
  r.selfUpdate = set?.server_agent_self_update ?? null;
  if (r.selfUpdate !== "auto") {
    r.needsAllow = true;
    return r;
  }
  r.runningMs = await a.running(30000);
  r.runtime = recordOf(ctx, SERVER)?.runtime ?? null;
  if (r.runningMs === null || r.runningMs === undefined) return r;
  await ctx.sleep(2500);
  a.permissionRequest("Bash", { command: "npm test" });
  r.raisedMs = await ctx.until(
    async () => (await bellOf(ctx, SERVER)).waitingRow,
    15000,
  );
  const before = await ctx.api("/api/server-info").catch(() => null);
  r.startedBefore = before?.startedAt ?? null;
  const since = Date.now();
  try {
    await a.mcp("den_restart_server", {
      reason: "gate 629: a restart while a dialog is open",
    });
  } catch (e) {
    r.mcpThrew = String(e?.message ?? e).slice(0, 200);
  }
  r.backMs = await ctx.until(async () => {
    const i = await ctx.api("/api/server-info").catch(() => null);
    return !!i?.startedAt && i.startedAt !== r.startedBefore;
  }, 120000);
  if (r.backMs === null) {
    r.mcpLog = JSON.stringify(ctx.stubLog(SERVER, { k: "shq" }) ?? null).slice(
      -400,
    );
    return r;
  }
  const upAt = Date.now();
  const info = await ctx.api("/api/server-info").catch(() => null);
  r.waitS = Number(info?.restartWaitSeconds) || WAIT_S;
  r.heldMs = await ctx.until(
    async () => (await bellOf(ctx, SERVER)).held,
    r.waitS * 1000 + 30000,
  );
  const left = r.waitS * 1000 + MARGIN_MS - (Date.now() - upAt);
  if (left > 0) await ctx.sleep(left);
  r.waitedMs = Date.now() - upAt;
  r.typedWhileOpen = await typedOf(a, since);
  r.bellWhileOpen = await bellOf(ctx, SERVER);
  const answered = Date.now();
  a.print(PROMPT);
  r.toldMs = await ctx.until(
    async () => ((await typedOf(a, answered)) ?? "").length > 0,
    30000,
  );
  r.typedAfter = ((await typedOf(a, answered)) ?? "").slice(0, 400);
  r.goneMs = await ctx.until(
    async () => !(await bellOf(ctx, SERVER)).held,
    30000,
  );
  const told = /"verb":"server-back","detail":"[^"]*agent:server told/;
  r.auditTold =
    (await ctx.until(
      () => told.test(ctx.readBed("state:audit.jsonl") ?? ""),
      15000,
    )) !== null;
  return r;
}

async function sayRefused(ctx, s) {
  const b = ctx.agent(SAY);
  const r = {
    running: s.sayRunningMs !== null && s.sayRunningMs !== undefined,
  };
  const rec = recordOf(ctx, SAY);
  r.ws = rec?.workspace ?? null;
  r.runtime = rec?.runtime ?? null;
  if (!r.running || !r.ws) return r;
  r.raisedMs = await raise(ctx, b, SAY);
  if (r.raisedMs === null) {
    r.noDialog = true;
    return r;
  }
  await ctx.sleep(1500);
  const since = Date.now();
  const res = await ctx.fetch(
    `/api/workspaces/${encodeURIComponent(r.ws)}/agents/${encodeURIComponent(SAY)}/say`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: PROBE }),
    },
  );
  r.status = res.status;
  const body = parse(res.body);
  r.code = body?.code ?? null;
  r.error = typeof body?.error === "string" ? body.error.slice(0, 200) : null;
  await ctx.sleep(1500);
  r.typed = await typedOf(b, since);
  r.auditSent = (ctx.readBed("state:audit.jsonl") ?? "")
    .split("\n")
    .map(parse)
    .some(
      (e) =>
        e?.verb === "agents" &&
        e.code === "say" &&
        e.target === SAY &&
        !e.outcome,
    );
  const rec2 = recordOf(ctx, SAY);
  r.testBed = rec2 ? rec2.testBed === true : null;
  return r;
}

async function hubHeld(ctx, s) {
  if (!ctx.hub) return { skip: true };
  const h = ctx.agent(s.hub, { workspace: HUB_WS });
  const r = {
    agent: s.hub,
    running: s.hubRunningMs !== null && s.hubRunningMs !== undefined,
  };
  if (!r.running) return r;
  r.raisedMs = await raise(ctx, h, s.hub);
  if (r.raisedMs === null) {
    r.noDialog = true;
    return r;
  }
  await ctx.sleep(1500);
  const token = `g629hub-${Date.now()}`;
  const since = Date.now();
  try {
    r.id =
      (
        await ctx.hub.comment({
          agent: s.hub,
          workspace: HUB_WS,
          text: `gate 629: a Hub comment while a dialog is open (${token})`,
        })
      )?.id ?? null;
  } catch (e) {
    r.postThrew = String(e?.message ?? e).slice(0, 200);
    return r;
  }
  await ctx.sleep(HUB_QUIET_MS);
  r.typedWhileOpen = await typedOf(h, since);
  r.stateWhileOpen = (await ctx.hub.delivery?.(r.id).catch(() => null)) ?? null;
  const answered = Date.now();
  h.print(PROMPT);
  await h.hook("PostToolUse", { tool_name: "Bash" });
  r.toldMs = await ctx.until(
    async () => ((await typedOf(h, answered)) ?? "").includes(token),
    60000,
  );
  const after = (await typedOf(h, answered)) ?? "";
  r.typedTimes = after.split(token).length - 1;
  if (r.stateWhileOpen)
    await ctx.until(async () => {
      const d = await ctx.hub.delivery(r.id).catch(() => null);
      return d?.state === "delivered" || hubBlind(d);
    }, 15000);
  r.stateAfter = (await ctx.hub.delivery?.(r.id).catch(() => null)) ?? null;
  return r;
}

export async function run(ctx, s) {
  const { yml, ...rest } = s ?? {};
  const out = { setup: { ...rest, yml: !!yml } };
  out.say = await sayRefused(ctx, s);
  out.hub = await hubHeld(ctx, s);
  out.back = await restartNote(ctx);
  ctx.log?.(`629: ${JSON.stringify(out)}`);
  return out;
}

export async function teardown(ctx, s) {
  if (!(await answering(ctx))) {
    ctx.cli(["web", "up", "--no-open"]);
    await ctx.until(() => answering(ctx), 60000);
  }
  try {
    await s?.yml?.close?.();
  } catch {
    /* empty */
  }
  try {
    server(ctx).print(PROMPT);
    if (s?.serverWasRunning === false) server(ctx).stop();
  } catch {
    /* empty */
  }
  try {
    if (ctx.agent(SAY).state()) ctx.agent(SAY).remove();
    if (ctx.hub && s?.hub && ctx.agent(s.hub, { workspace: HUB_WS }).state())
      ctx.agent(s.hub, { workspace: HUB_WS }).remove();
  } catch {
    /* empty */
  }
}

function hubRow(h) {
  if (!h || h.skip)
    return {
      clause: clauses[1],
      ok: null,
      skip: "needs-hub",
      detail: "the bed has no Hub and no way to queue a comment for an agent",
    };
  if (h.running && h.noDialog)
    return {
      clause: clauses[1],
      ok: null,
      skip: "needs-dialog",
      detail: `${h.agent}: ${NO_DIALOG}; no comment posted`,
    };
  const ok =
    h.running === true &&
    !!h.id &&
    h.typedWhileOpen === "" &&
    h.toldMs != null &&
    h.typedTimes === 1 &&
    (h.stateWhileOpen == null ||
      h.stateWhileOpen.state === "held" ||
      hubBlind(h.stateWhileOpen)) &&
    (h.stateWhileOpen == null ||
      h.stateAfter?.state === "delivered" ||
      hubBlind(h.stateAfter));
  const detail = !h.running
    ? `the ${h.agent} stub did not run in ${HUB_WS}`
    : h.postThrew
      ? `the comment could not be posted: ${h.postThrew}`
      : `comment ${h.id}; typed while open ${JSON.stringify((h.typedWhileOpen ?? "(the stub can't say)").slice(0, 80))} after ${HUB_QUIET_MS} ms; Hub state then ${JSON.stringify(h.stateWhileOpen)}; typed after the answer ${h.toldMs} ms, ${h.typedTimes} time(s); Hub state after ${JSON.stringify(h.stateAfter)}`;
  return { clause: clauses[1], ok, detail };
}

export function expect(r) {
  const res = r ?? {};
  const b = res.back ?? {};
  const y = res.say ?? {};
  const running = b.runningMs !== null && b.runningMs !== undefined;
  const waitedPast = (b.waitedMs ?? 0) > (b.waitS ?? WAIT_S) * 1000;
  const c1 =
    running &&
    b.raisedMs != null &&
    b.backMs != null &&
    b.heldMs != null &&
    waitedPast &&
    b.typedWhileOpen === "" &&
    b.bellWhileOpen?.held === true &&
    b.bellWhileOpen?.waitingRow === true &&
    b.toldMs != null &&
    (b.typedAfter ?? "").length > 0 &&
    b.goneMs != null;
  const d1 = !running
    ? `the server agent did not run (${b.runningMs})`
    : b.backMs == null
      ? `Den did not come back on a new process after den_restart_server (self_update ${b.selfUpdate}; ${b.mcpThrew ?? "no throw"}; its answer ${b.mcpLog}); a restart held for an Allow fails here`
      : `runtime ${b.runtime}; waiting row raised ${b.raisedMs} ms; self_update ${b.selfUpdate}; back ${b.backMs} ms; wait ${b.waitS} s, waited ${b.waitedMs} ms; held item ${b.heldMs} ms; typed while open ${JSON.stringify((b.typedWhileOpen ?? "(the stub can't say)").slice(0, 80))}; bell then ${JSON.stringify(b.bellWhileOpen ?? null)}; typed after the answer ${b.toldMs} ms (${(b.typedAfter ?? "").length} chars); held item gone ${b.goneMs} ms; audit told ${b.auditTold}`;
  const c4 =
    y.running === true &&
    !!y.ws &&
    y.status === 409 &&
    y.code === "dialog_open" &&
    y.auditSent === false &&
    y.typed === "";
  const d4 = `runtime ${y.runtime}; ws ${y.ws}; status ${y.status} ${y.code}: ${y.error}; typed ${y.typed === null ? "(the stub can't say)" : JSON.stringify(y.typed)}; audit sent ${y.auditSent}`;
  return [
    b.needsAllow
      ? {
          clause: clauses[0],
          ok: null,
          skip: "person",
          detail: `server_agent.self_update is ${JSON.stringify(b.selfUpdate)}, so den_restart_server waits for the person's Allow; a check never presses one, and never changes the person's setting`,
        }
      : { clause: clauses[0], ok: c1, detail: d1 },
    hubRow(r?.hub),
    {
      clause: clauses[2],
      ok: null,
      skip: "needs-tool-list-change",
      detail:
        "the bed can't change an agent's tool list, so no tools note is sent",
    },
    y.status === 403 && y.code !== "fixture_scope" && y.testBed === true
      ? {
          clause: clauses[3],
          ok: false,
          detail: `the test operator's say was refused for ${SAY}, which Den marked testBed: 403 ${y.code ?? "(no code)"}: ${y.error} (issue 956 or the mark is broken); nothing was typed: ${JSON.stringify(y.typed)}`,
        }
      : y.status === 403
        ? {
            clause: clauses[3],
            ok: null,
            skip: "needs-fixture-say",
            detail: `the say never reached the dialog: 403 ${y.code ?? "(no code)"}: ${y.error}; ${y.code === "fixture_scope" ? "the operator path is off on this bed (issue 814)" : y.testBed === false ? `${SAY} has no testBed mark: not started with --test-person (issues 943, 956)` : `${SAY}'s record couldn't be read, so its testBed mark is unknown`}; nothing was typed: ${JSON.stringify(y.typed)}`,
          }
        : y.running === true && y.noDialog
          ? {
              clause: clauses[3],
              ok: null,
              skip: "needs-dialog",
              detail: `${SAY}: ${NO_DIALOG}; no message sent`,
            }
          : { clause: clauses[3], ok: c4, detail: d4 },
  ];
}
