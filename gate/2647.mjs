export const issue = 2647;
export const clauses = [
  "a notice delivered while the agent is busy is sent as a turn when the agent's turn ends, and the input box is empty afterwards",
  "a notice already delivered is never typed again",
  "Hand off on a busy agent queues, then fires once",
];
export const timeoutMs = 300000;

const LEAD = "gate-2647-lead";
const HAND = "gate-2647-hand";
const ASKERS = ["gate-2647-ask1", "gate-2647-ask2"];
const IDS = [LEAD, HAND, ...ASKERS];
const BUSY_S = 45;
const DELIVER_MS = 90000;
const SETTLE_MS = 20000;
const HANDOFF = /handoff\.md/;

const parse = (b) => {
  if (b && typeof b === "object") return b;
  try {
    return JSON.parse(b);
  } catch {
    return null;
  }
};

const count = (rows, match) =>
  rows.reduce((n, r) => n + String(r.v).split(match).length - 1, 0);

const inputs = (ctx, id, since, k = "input") => ctx.stubLog(id, { since, k });

const unsent = (ctx, id, since) =>
  ctx
    .agent(id)
    .typed({ since })
    .map((t) => t.text)
    .join("")
    .split(/[\r\n]/)
    .at(-1).length;

export async function setup(ctx) {
  const s = { started: {}, running: {} };
  for (const id of IDS) {
    const a = ctx.agent(id);
    s.started[id] = a.start(id === LEAD ? "orchestrator" : "tester")?.code;
    s.running[id] = (await a.running(30000)) != null;
  }
  s.ws = parse(ctx.readBed(`state:agents/${HAND}.json`))?.workspace ?? null;
  await ctx.sleep(2500);
  return s;
}

async function notices(ctx) {
  const tokens = ASKERS.map((id) => `${id}-${Date.now().toString(36)}`);
  const since = Date.now();
  ctx.agent(LEAD).line(`/busy ${BUSY_S}`);
  await ctx.sleep(3000);
  for (const [i, id] of ASKERS.entries())
    ctx.agent(id).askHuman(`Gate check ${tokens[i]}?`);
  const asked = (i) =>
    ctx
      .stubLog(ASKERS[i], { since, k: "sh" })
      .find((x) => String(x.v?.cmd).includes(tokens[i]));
  await ctx.until(async () => tokens.every((_, i) => asked(i)), 30000);
  const busyEnds = since + BUSY_S * 1000;
  const askedBusy = tokens.map((_, i) => {
    const row = asked(i);
    return !!row && row.v.status === 0 && Date.parse(row.t) < busyEnds;
  });
  const got = (t) => count(inputs(ctx, LEAD, since), t);
  const deliveredMs = await ctx.until(
    async () => tokens.every((t) => got(t) > 0),
    DELIVER_MS,
  );
  await ctx.sleep(SETTLE_MS);
  const dropped = inputs(ctx, LEAD, since, "ignored-mid-turn");
  return {
    deliveredMs,
    askedBusy,
    times: tokens.map(got),
    midTurn: tokens.map((t) => count(dropped, t)),
    unsent: unsent(ctx, LEAD, since),
  };
}

async function handoff(ctx, ws) {
  const since = Date.now();
  ctx.agent(HAND).line(`/busy ${BUSY_S}`);
  await ctx.sleep(3000);
  const r = await ctx.fetch(
    `/api/workspaces/${encodeURIComponent(ws)}/agents/${HAND}/handoff`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    },
  );
  const body = parse(r.body) ?? {};
  const asked = () =>
    inputs(ctx, HAND, since).filter((x) => HANDOFF.test(String(x.v))).length;
  const firedMs = await ctx.until(async () => asked() > 0, DELIVER_MS);
  await ctx.sleep(SETTLE_MS);
  return {
    status: r.status,
    queued: body.queued === true,
    firedMs,
    times: asked(),
    midTurn: inputs(ctx, HAND, since, "ignored-mid-turn").filter((x) =>
      HANDOFF.test(String(x.v)),
    ).length,
    unsent: unsent(ctx, HAND, since),
  };
}

export async function run(ctx, s) {
  const ready = IDS.every((id) => s.running[id]) && !!s.ws;
  if (!ready) return { ready, started: s.started, running: s.running };
  return {
    ready,
    notices: await notices(ctx),
    handoff: await handoff(ctx, s.ws),
  };
}

export function expect(got) {
  const results = Array.isArray(got) ? got.map((c) => c.result) : [got];
  const all = (f) =>
    results.length > 0 && results.every((r) => r.ready === true && f(r));
  const detail = `${JSON.stringify(results)} (busy is the bed's stand-in's, not a real agent's: this does not replace the live proof)`;
  return [
    {
      clause: clauses[0],
      ok: all(
        (r) =>
          r.notices.askedBusy.every(Boolean) &&
          r.notices.times.every((n) => n > 0) &&
          r.notices.midTurn.every((n) => n === 0) &&
          r.notices.unsent === 0,
      ),
      detail,
    },
    {
      clause: clauses[1],
      ok: all(
        (r) =>
          r.notices.askedBusy.every(Boolean) &&
          r.notices.times.every((n) => n === 1),
      ),
      detail,
    },
    results.some((r) => r.ready === true && r.handoff?.status === 403)
      ? {
          clause: clauses[2],
          ok: null,
          skip: "handoff-refused-for-the-bed-person",
          detail,
        }
      : {
          clause: clauses[2],
          ok: all(
            (r) =>
              r.handoff.status === 200 &&
              r.handoff.queued &&
              r.handoff.times === 1 &&
              r.handoff.midTurn === 0 &&
              r.handoff.unsent === 0,
          ),
          detail,
        },
  ];
}

export async function teardown(ctx) {
  for (const id of IDS) if (ctx.agent(id).state()) ctx.agent(id).remove();
}
