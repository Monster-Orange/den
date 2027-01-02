
export const issue = 732;
export const clauses = [
  "an agent whose turn ended, with a background shell still running: a Hub comment for it is typed within seconds",
  "the same agent mid-turn: the comment waits, then is typed once the turn ends",
  "a restart after its turn on that agent still asks about the job (job_running), and nothing restarts",
];
export const timeoutMs = 300000;

const WS = "proj-gate";
const NAME = "gate-732";
const JOB_S = 270;
const SEEN_MS = 20000;
const TYPED_MS = 30000;
const HOLD_MS = 15000;
const TURN_MS = 20000;
const SETTLE_MS = 3000;
const BUSY = "the agent is busy with a turn";
const PROMPT = "\\u001b[2J\\u001b[H> ";

const parse = (b) => {
  if (b && typeof b === "object") return b;
  try {
    return JSON.parse(b);
  } catch {
    return null;
  }
};

const fresh = (p) =>
  `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function typedOf(a, since) {
  try {
    const rows = await a.typed({ since });
    if (!Array.isArray(rows)) return null;
    return rows.map((x) => `${x?.text ?? ""}${x?.enter ? "\\r" : ""}`).join("");
  } catch {
    return null;
  }
}

function heldReason(ctx, id) {
  const f = parse(ctx.readBed("state:hub/deliveries-seen.json"));
  const q = f?.held?.queue?.[id];
  if (!Array.isArray(q)) return null;
  return q.map((r) => r?.held_reason).find((x) => typeof x === "string") ?? "";
}

function openTurn(ctx, id) {
  const f = parse(ctx.readBed("state:hub/deliveries-seen.json"));
  return f?.held?.active?.[id] ?? null;
}

const times = (text, mark) =>
  typeof text === "string" ? text.split(mark).length - 1 : null;

function sessionOf(ctx, id) {
  return parse(ctx.readBed(`state:agents/${id}.json`))?.session?.id ?? null;
}

async function say(ctx, id, text) {
  const r = await ctx.fetch(
    `/api/workspaces/${encodeURIComponent(WS)}/agents/${encodeURIComponent(id)}/say`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text }),
    },
  );
  return { status: r?.status ?? null, code: parse(r?.body)?.code ?? null };
}

async function restartProbe(ctx, id) {
  const r = await ctx.fetch(
    `/api/workspaces/${encodeURIComponent(WS)}/agents/${encodeURIComponent(id)}/restart`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ when: "after-turn" }),
    },
  );
  const b = parse(r?.body) ?? {};
  return {
    status: r?.status ?? null,
    code: b.code ?? null,
    job: b.job ?? null,
    pending: b.pending ?? null,
  };
}

const line = (o) => JSON.stringify(o).replace(/'/g, "");

async function append(ctx, a, id, rec) {
  const file = ctx.transcriptPath(id);
  if (!file) return false;
  const r = await a.sh(`printf '%s\\n' '${line(rec)}' >> '${file}'`, 30000);
  return r?.status === 0;
}

async function endTurn(ctx, a, id, text) {
  await append(ctx, a, id, {
    type: "assistant",
    timestamp: new Date().toISOString(),
    message: {
      role: "assistant",
      stop_reason: "end_turn",
      content: [{ type: "text", text }],
    },
  });
  a.print(text);
  await a.hook("Stop", {
    stop_hook_active: false,
    last_assistant_message: text,
  });
  a.print(PROMPT);
}

async function startTurn(ctx, a, id, text) {
  const ok = await append(ctx, a, id, {
    type: "user",
    timestamp: new Date().toISOString(),
    message: { role: "user", content: text },
  });
  a.print("✻ Working…");
  return ok;
}

async function answer(ctx, a, id, comment) {
  const mine = () => {
    const open = openTurn(ctx, id);
    return open?.ids?.includes(comment) ? open : null;
  };
  const started = await startTurn(ctx, a, id, "read the comment");
  const busyMs = await ctx.until(() => mine()?.sawBusy === true, TURN_MS);
  await endTurn(ctx, a, id, "Read the comment.");
  const overMs = await ctx.until(() => !mine(), TURN_MS);
  return { started, busyMs, overMs };
}

async function post(ctx, s, token, text) {
  return (
    (
      await ctx.hub.comment({
        agent: s.id,
        workspace: WS,
        text: `${text} (${token})`,
      })
    )?.id ?? null
  );
}

export async function setup(ctx) {
  const id = fresh(NAME);
  return { id, hub: !!ctx.hub };
}

export async function run(ctx, s) {
  const r = { hub: s?.hub === true, agent: s?.id };
  if (!r.hub) return r;
  const a = ctx.agent(s.id, { workspace: WS });
  r.start = a.start("tester")?.code ?? null;
  const ran = await a.running(30000);
  r.running = ran !== null && ran !== undefined;
  if (!r.running) return r;
  await ctx.sleep(2000);
  r.transcript = !!ctx.transcriptPath(s.id);
  await endTurn(ctx, a, s.id, "Watching the build log in the background.");

  const bg = await say(ctx, s.id, `/bg ${JOB_S} g732`);
  r.bg = { status: bg.status, code: bg.code };
  await ctx.sleep(2000);
  await endTurn(ctx, a, s.id, "Started the watcher in the background.");
  await ctx.sleep(2000);

  r.session = sessionOf(ctx, s.id);
  r.probe = await restartProbe(ctx, s.id);
  for (
    let i = 0;
    r.probe.code !== "job_running" &&
    r.probe.status !== 202 &&
    i < SEEN_MS / 2000;
    i++
  ) {
    await ctx.sleep(2000);
    r.probe = await restartProbe(ctx, s.id);
  }
  r.seen = r.probe.code === "job_running";
  if (!r.seen) return r;
  await ctx.sleep(3000);
  r.sameSession = sessionOf(ctx, s.id) === r.session && !!r.session;

  const t1 = `g732idle-${Date.now()}`;
  const since1 = Date.now();
  try {
    r.id1 = await post(
      ctx,
      s,
      t1,
      "gate 732: a comment while a background job runs",
    );
  } catch (e) {
    r.postThrew = String(e?.message ?? e).slice(0, 200);
    return r;
  }
  r.typed1Ms = await ctx.until(
    async () => ((await typedOf(a, since1)) ?? "").includes(t1),
    TYPED_MS,
  );
  r.delivery1 = r.id1 ? await ctx.hub.delivery(r.id1).catch(() => null) : null;

  if (!r.transcript) return r;
  r.turn1 = await answer(ctx, a, s.id, r.id1);
  await ctx.sleep(2000);
  r.turnStarted = await startTurn(ctx, a, s.id, "check the log again");
  await ctx.sleep(1500);
  const t2 = `g732busy-${Date.now()}`;
  const since2 = Date.now();
  try {
    r.id2 = await post(ctx, s, t2, "gate 732: a comment mid-turn");
  } catch (e) {
    r.postThrew = String(e?.message ?? e).slice(0, 200);
    return r;
  }
  r.reasonMs = await ctx.until(() => !!heldReason(ctx, s.id), HOLD_MS);
  r.reason = heldReason(ctx, s.id);
  const left = HOLD_MS - (Date.now() - since2);
  if (left > 0) await ctx.sleep(left);
  r.typedWhileBusy = ((await typedOf(a, since2)) ?? "").includes(t2);
  r.probeMid = await restartProbe(ctx, s.id);
  await endTurn(ctx, a, s.id, "Checked it.");
  r.typed2Ms = await ctx.until(
    async () => ((await typedOf(a, since2)) ?? "").includes(t2),
    TYPED_MS,
  );
  r.turn2 = await answer(ctx, a, s.id, r.id2);
  await ctx.until(async () => {
    r.probe2 = await restartProbe(ctx, s.id);
    r.probe2First ??= r.probe2;
    return r.probe2.code === "job_running";
  }, SEEN_MS);
  await ctx.sleep(SETTLE_MS);
  r.typed2Times = times(await typedOf(a, since2), t2);
  r.sameSession2 = !!r.session && sessionOf(ctx, s.id) === r.session;
  ctx.log?.(`732: ${JSON.stringify(r)}`);
  return r;
}

export async function teardown(ctx, s) {
  if (!s?.id) return;
  try {
    const a = ctx.agent(s.id, { workspace: WS });
    if (a.state()) {
      await say(ctx, s.id, "/bg-stop").catch(() => null);
      a.remove();
    }
  } catch {
    /* empty */
  }
}

const skipAll = (skip, detail) =>
  clauses.map((clause) => ({ clause, ok: null, skip, detail }));

export function expect(res) {
  const r = res ?? {};
  if (!r.hub)
    return skipAll(
      "needs-hub",
      "the bed has no Hub, so no comment can reach an agent",
    );
  if (!r.running)
    return clauses.map((clause) => ({
      clause,
      ok: false,
      detail: `the ${r.agent} stub did not run in ${WS} (start ${r.start})`,
    }));
  if (!r.seen)
    return skipAll(
      "needs-background-job",
      `Den saw no job under the stub's session (/bg answered ${JSON.stringify(r.bg ?? null)}; restart after its turn answered ${JSON.stringify(r.probe)}): the bed's stub kept no background shell under it`,
    );
  const c3 =
    r.probe.status === 409 &&
    r.probe.code === "job_running" &&
    typeof r.probe.job?.minutes === "number" &&
    r.sameSession === true;
  const row3 = {
    clause: clauses[2],
    ok: c3,
    detail: `restart after its turn: ${JSON.stringify(r.probe)}; same session after ${r.sameSession}; after clause 2: ${JSON.stringify(r.probe2 ?? null)}`,
  };
  const row1 = {
    clause: clauses[0],
    ok: !r.postThrew && !!r.id1 && r.typed1Ms != null,
    detail: r.postThrew
      ? `the comment could not be posted: ${r.postThrew}`
      : `comment ${r.id1}: typed ${r.typed1Ms} ms (limit ${TYPED_MS}); Hub then ${JSON.stringify(r.delivery1)}`,
  };
  let row2;
  if (!r.transcript)
    row2 = {
      clause: clauses[1],
      ok: null,
      skip: "needs-transcript",
      detail:
        "the stub wrote no conversation file, so no turn could be started",
    };
  else {
    const asked =
      r.probeMid?.code === "job_running" ||
      (r.probeMid?.status === 202 && r.probeMid.pending === true);
    row2 = {
      clause: clauses[1],
      ok:
        r.turn1?.busyMs != null &&
        r.turn1.overMs != null &&
        r.turnStarted === true &&
        !!r.id2 &&
        r.typedWhileBusy === false &&
        r.reason === BUSY &&
        r.typed2Ms != null &&
        r.typed2Times === 1 &&
        asked &&
        r.probe2?.status === 409 &&
        r.probe2.code === "job_running" &&
        r.sameSession2 === true,
      detail: `the first comment's turn ${JSON.stringify(r.turn1 ?? null)}; turn started ${r.turnStarted}; comment ${r.id2}: typed while mid-turn ${r.typedWhileBusy}; Den's held reason ${JSON.stringify(r.reason)} (${r.reasonMs} ms); a restart asked mid-turn ${JSON.stringify(r.probeMid ?? null)}; typed after the turn ended ${r.typed2Ms} ms, ${r.typed2Times} time(s); its turn ${JSON.stringify(r.turn2 ?? null)}; a restart asked then ${JSON.stringify(r.probe2 ?? null)}, at first ${JSON.stringify(r.probe2First ?? null)}; same session ${r.sameSession2}`,
    };
  }
  return [row1, row2, row3];
}
