import * as fs from "node:fs";
import * as path from "node:path";

export const issue = 2886;
export const clauses = [
  "a message to an idle agent arrives once, by socket",
  "a message to a busy agent arrives once, when its turn ends",
  "a message handed over just before the agent's session ends is sent once more after about 2 minutes and is read once, and the message behind it arrives too",
  "after a Den restart the server agent is told once that Den is back, and no message stays handed or waiting for an idle agent",
];
export const items = [2886];
export const timeoutMs = 1500000;

const ID = "gate-2886-route";
const BUSY_S = 100;
const HELD_S = 600;
const ARRIVE_MS = 180000;
const AGAIN_MS = 420000;
const SETTLE_MS = 30000;
const AGAIN_MIN_MS = 100000;
const AGAIN_MAX_MS = 300000;

const parse = (t) => {
  try {
    return t ? JSON.parse(t) : null;
  } catch {
    return null;
  }
};

function records(ctx, id) {
  const file = ctx.transcriptPath(id);
  if (!file) return [];
  return fs.readFileSync(file, "utf8").split("\n").map(parse).filter(Boolean);
}

const textOf = (r) => {
  if (r.type === "user") {
    const c = r.message?.content;
    if (typeof c === "string") return c;
    return Array.isArray(c) ? c.map((b) => b?.text ?? "").join("\n") : "";
  }
  if (r.type === "attachment" && r.attachment?.type === "queued_command")
    return String(r.attachment.prompt ?? r.attachment.content ?? "");
  return "";
};

const outbox = (ctx, id) => parse(ctx.readBed("state:outbox.json"))?.[id] ?? [];

const rowFor = (ctx, id, name) =>
  outbox(ctx, id).find((m) => String(m.text).includes(name)) ?? null;

const reads = (ctx, id, row) =>
  row
    ? records(ctx, id).filter((r) => textOf(r).includes(`[den:${row.id}`))
    : [];

const enqueued = (ctx, id, row) =>
  row
    ? records(ctx, id).filter(
        (r) =>
          r.type === "queue-operation" &&
          r.operation === "enqueue" &&
          String(r.content).includes(`[den:${row.id}`),
      )
    : [];

const typed = (ctx, id, since, name) =>
  (ctx.stubLog(id, { since, k: "keys" }) ?? [])
    .map((x) => x?.v?.text ?? "")
    .join("")
    .includes(name);

async function watch(ctx, a, dir, name) {
  const file = path.join(dir, name);
  a.mcp("github_watch", { file });
  await ctx.sleep(3000);
  await a.sh(`printf x > '${file}'`, 30000);
}

async function start(ctx, a) {
  a.start("tester");
  if ((await a.running(60000)) == null) return null;
  await ctx.sleep(3000);
  const st = (ctx.stubLog(ID, { k: "start" }) ?? []).findLast(
    (x) => x?.v?.filesDir,
  );
  return st?.v?.filesDir ?? null;
}

async function idle(ctx, a, dir, stamp) {
  const name = `g2886-idle-${stamp}`;
  const since = new Date(ctx.now()).toISOString();
  await watch(ctx, a, dir, name);
  await ctx.until(
    () => reads(ctx, ID, rowFor(ctx, ID, name)).length > 0,
    ARRIVE_MS,
  );
  await ctx.sleep(SETTLE_MS);
  const row = rowFor(ctx, ID, name);
  return {
    reads: reads(ctx, ID, row).length,
    route: row?.route ?? null,
    state: row?.state ?? null,
    typed: typed(ctx, ID, since, name),
  };
}

async function busy(ctx, a, dir, stamp) {
  const name = `g2886-busy-${stamp}`;
  const busyAt = ctx.now();
  a.line(`/busy ${BUSY_S}`);
  await ctx.sleep(2000);
  await watch(ctx, a, dir, name);
  await ctx.until(
    () => enqueued(ctx, ID, rowFor(ctx, ID, name)).length > 0,
    BUSY_S * 1000,
  );
  const mid = reads(ctx, ID, rowFor(ctx, ID, name)).length;
  const queuedMidTurn = ctx.now() - busyAt < BUSY_S * 1000;
  await ctx.until(
    () => reads(ctx, ID, rowFor(ctx, ID, name)).length > 0,
    ARRIVE_MS,
  );
  const [first] = reads(ctx, ID, rowFor(ctx, ID, name));
  await ctx.sleep(SETTLE_MS);
  const row = rowFor(ctx, ID, name);
  return {
    queuedMidTurn,
    readsMidTurn: mid,
    reads: reads(ctx, ID, row).length,
    afterTurn: !!first && Date.parse(first.timestamp) >= busyAt + BUSY_S * 1000,
    route: row?.route ?? null,
  };
}

async function lost(ctx, a, dir, stamp) {
  const names = [`g2886-first-${stamp}`, `g2886-behind-${stamp}`];
  a.line(`/busy ${HELD_S}`);
  await ctx.sleep(2000);
  for (const name of names) await watch(ctx, a, dir, name);
  const handed = () =>
    names.every((n) => enqueued(ctx, ID, rowFor(ctx, ID, n)).length > 0);
  await ctx.until(handed, ARRIVE_MS);
  const before = {
    handed: handed(),
    reads: names.map((n) => reads(ctx, ID, rowFor(ctx, ID, n)).length),
  };
  a.stop();
  await ctx.until(() => a.state() !== "running", 60000);
  a.resume();
  const running = (await a.running(60000)) != null;
  await ctx.until(
    () => names.every((n) => reads(ctx, ID, rowFor(ctx, ID, n)).length > 0),
    AGAIN_MS,
  );
  await ctx.sleep(SETTLE_MS);
  const rows = names.map((n) => rowFor(ctx, ID, n));
  const [leading] = names;
  const sent = enqueued(ctx, ID, rowFor(ctx, ID, leading)).map((r) =>
    Date.parse(r.timestamp),
  );
  return {
    ...before,
    running,
    readsAfter: rows.map((r) => reads(ctx, ID, r).length),
    sends: sent.length,
    againMs: sent.length > 1 ? sent[1] - sent[0] : null,
  };
}

const serverRows = (ctx, since) =>
  outbox(ctx, "server").filter(
    (m) => m.sender?.kind === "den" && m.createdAt >= since,
  );

async function cycle(ctx, server) {
  server.stop();
  await ctx.until(() => server.state() !== "running", 60000);
  server.resume();
  return (await server.running(60000)) != null;
}

async function restart(ctx, state) {
  const settings = await ctx.api("/api/settings").catch(() => null);
  const mode = settings?.server_agent_self_update ?? null;
  if (mode !== "auto") return { held: mode };
  const server = ctx.agent("server", { workspace: "den-server" });
  if (!(await cycle(ctx, server))) return { serverRunning: false };
  state.server = true;
  await ctx.sleep(5000);
  const before = await ctx.api("/api/server-info").catch(() => null);
  const since = ctx.now();
  server.mcp("den_restart_server", { reason: "gate 2886: one note back" });
  const back = await ctx.until(async () => {
    const i = await ctx.api("/api/server-info").catch(() => null);
    return !!i && i.pid !== before?.pid;
  }, 180000);
  if (back == null) return { serverRunning: true, back: false };
  await ctx.until(
    () =>
      serverRows(ctx, since).some((m) => reads(ctx, "server", m).length > 0),
    ARRIVE_MS + 120000,
  );
  await ctx.sleep(180000);
  const told = serverRows(ctx, since).filter(
    (m) => reads(ctx, "server", m).length > 0,
  );
  const stuck = ["server", ID].flatMap((id) =>
    outbox(ctx, id)
      .filter((m) => m.state === "handed" || m.state === "waiting")
      .map((m) => ({ agent: id, state: m.state })),
  );
  return {
    serverRunning: true,
    back: true,
    notes: told.length,
    reads: told.reduce((n, m) => n + reads(ctx, "server", m).length, 0),
    stuck,
  };
}

export async function setup(ctx) {
  const state = { supported: typeof ctx.stub?.socket === "function" };
  if (!state.supported) return state;
  ctx.stub.socket(true);
  state.agent = true;
  return state;
}

export async function run(ctx, state) {
  if (!state.supported) return { unsupported: true };
  ctx.now ??= () => Date.now();
  const a = ctx.agent(ID);
  const dir = await start(ctx, a);
  if (!dir) return { notStarted: true };
  const stamp = ctx.now().toString(36);
  const r = {};
  r.idle = await idle(ctx, a, dir, stamp);
  r.busy = await busy(ctx, a, dir, stamp);
  r.lost = await lost(ctx, a, dir, stamp);
  r.restart = await restart(ctx, state);
  return r;
}

export async function teardown(ctx, state) {
  if (!state?.supported) return;
  ctx.stub.socket(false);
  const a = ctx.agent(ID);
  if (a.state()) a.remove();
  if (state.server)
    await cycle(ctx, ctx.agent("server", { workspace: "den-server" }));
}

const row = (clause, ok, facts) => ({
  clause,
  ok,
  detail: JSON.stringify(facts ?? null).slice(0, 300),
});

export function expect(r) {
  if (r?.unsupported)
    return clauses.map((clause) => ({
      clause,
      ok: null,
      skip: "needs-stub-socket",
      detail: "the bed's stub publishes no messaging socket",
    }));
  if (r?.notStarted)
    return clauses.map((clause) =>
      row(clause, false, "the stub agent didn't start"),
    );
  const i = r?.idle ?? {};
  const b = r?.busy ?? {};
  const l = r?.lost ?? {};
  const s = r?.restart ?? {};
  const rows = [
    row(
      clauses[0],
      i.reads === 1 &&
        i.route === "socket" &&
        i.state === "delivered" &&
        i.typed === false,
      i,
    ),
    row(
      clauses[1],
      b.queuedMidTurn === true &&
        b.readsMidTurn === 0 &&
        b.reads === 1 &&
        b.afterTurn === true &&
        b.route === "socket",
      b,
    ),
    row(
      clauses[2],
      l.handed === true &&
        l.running === true &&
        (l.reads ?? []).every((n) => n === 0) &&
        l.readsAfter?.length === 2 &&
        l.readsAfter.every((n) => n === 1) &&
        l.sends === 2 &&
        l.againMs >= AGAIN_MIN_MS &&
        l.againMs <= AGAIN_MAX_MS,
      l,
    ),
  ];
  if (s.held !== undefined)
    rows.push({
      clause: clauses[3],
      ok: null,
      skip: "person",
      detail: `server_agent.self_update is ${JSON.stringify(s.held)}: a restart waits for the person's Allow`,
    });
  else
    rows.push(
      row(
        clauses[3],
        s.back === true &&
          s.notes === 1 &&
          s.reads === 1 &&
          s.stuck?.length === 0,
        s,
      ),
    );
  return rows;
}
