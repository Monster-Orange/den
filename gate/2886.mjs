import * as fs from "node:fs";
import * as path from "node:path";

export const issue = 2886;
export const clauses = [
  "a message to an idle agent arrives once, by socket",
  "a message to a busy agent arrives once, when its turn ends",
  "a message handed over just before the agent's session ends is sent once more after about 2 minutes and is read once, and the message behind it arrives too",
  "after a Den restart the server agent is told once that Den is back, and no message stays handed or waiting for an idle agent",
  "words a person typed and didn't send stay in the box while a message arrives once, by socket",
  "with a permission dialog open a message waits with the reason permission, and arrives once after the dialog is gone",
];
export const matrix = { browsers: ["chromium"], widths: [1280] };
export const items = [2886];
export const timeoutMs = 2100000;

const ID = "gate-2886-route";
const BUSY_S = 100;
const HELD_S = 600;
const ARRIVE_MS = 180000;
const AGAIN_MS = 420000;
const SETTLE_MS = 30000;
const AGAIN_MIN_MS = 100000;
const AGAIN_MAX_MS = 300000;
const WATCH_MS = 30000;
const DRAW_MS = 15000;
const SHOWN_MS = 1000;
const KEYS_MS = 3000;
const HELD_MS = 30000;
const TRIES = 20;
const DRAFT = "zq";

const RULE = "─".repeat(40);
const boxed = (line) =>
  `\x1b[2J\x1b[H${RULE}\r\n  ${line}\r\n${RULE}\r\n  ? for shortcuts\x1b[1;1H`;
export const SCREENS = {
  empty: boxed(""),
  dialog: "\x1b[2J\x1b[HDo you want to proceed?\r\n❯ 1. Yes\r\n  2. No\r\n",
};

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

const carries = (text, name) => text.includes("[den:") && text.includes(name);

const reads = (ctx, id, name) =>
  records(ctx, id).filter((r) => carries(textOf(r), name));

const enqueued = (ctx, id, name) =>
  records(ctx, id).filter(
    (r) =>
      r.type === "queue-operation" &&
      r.operation === "enqueue" &&
      carries(String(r.content), name),
  );

const typed = (ctx, id, since, name) =>
  (ctx.stubLog(id, { since, k: "keys" }) ?? [])
    .map((x) => x?.v?.text ?? "")
    .join("")
    .includes(name);

const startRow = (ctx, id) =>
  (ctx.stubLog(id, { k: "start" }) ?? []).findLast((x) => x?.v?.filesDir);

const quote = (text) => `'${String(text).replaceAll("'", "'\\''")}'`;

function agentMcpCommand(ctx, id) {
  const argv = startRow(ctx, id)?.v.argv ?? [];
  const given = argv[argv.indexOf("--mcp-config") + 1] ?? "";
  const config = parse(
    given.startsWith("{") ? given : fs.readFileSync(given, "utf8"),
  );
  const den = Object.values(config?.mcpServers ?? {}).find((s) =>
    s.args?.includes("--actor"),
  );
  if (!den)
    throw new Error(
      `no agent MCP command in the stub's --mcp-config: ${JSON.stringify(argv)}`,
    );
  const env = Object.entries(den.env ?? {}).map(([k, v]) => `${k}=${quote(v)}`);
  return ["env", ...env, ...[den.command, ...den.args].map(quote)].join(" ");
}

function callTool(ctx, agent, id, marker, tool, args) {
  const from = new Date(ctx.now()).toISOString();
  agent.shq(
    `${marker} ${agentMcpCommand(ctx, id)} --call ${tool} ${quote(JSON.stringify(args))}`,
  );
  return () =>
    (ctx.stubLog(id, { since: from, k: "sh" }) ?? []).find((x) =>
      String(x.v?.cmd).startsWith(marker),
    )?.v;
}

async function watch(ctx, a, dir, name) {
  const file = path.join(dir, name);
  const answer = callTool(ctx, a, ID, `: ${name};`, "github_watch", { file });
  await ctx.until(() => !!answer(), WATCH_MS);
  const got = answer();
  if (got?.status === 0 && /\bfw-[0-9a-f]{8}\b/.test(got.out)) return file;
  const why = got
    ? `exit ${got.status} out=${got.out ?? ""} err=${got.err ?? ""}`
    : "no answer from github_watch";
  throw Object.assign(new Error(`watch not made: ${why}`), {
    code: "watch_not_made",
  });
}

const fire = (file) => fs.writeFileSync(file, "x");

async function start(ctx, a) {
  a.start("tester");
  if ((await a.running(60000)) == null) return null;
  await ctx.sleep(3000);
  return startRow(ctx, ID)?.v?.filesDir ?? null;
}

async function idle(ctx, a, dir, stamp) {
  const name = `g2886-idle-${stamp}`;
  const since = new Date(ctx.now()).toISOString();
  fire(await watch(ctx, a, dir, name));
  await ctx.until(
    () => reads(ctx, ID, name).length > 0,
    ARRIVE_MS,
  );
  await ctx.sleep(SETTLE_MS);
  const row = rowFor(ctx, ID, name);
  return {
    reads: reads(ctx, ID, name).length,
    route: row?.route ?? null,
    state: row?.state ?? null,
    typed: typed(ctx, ID, since, name),
  };
}

async function busy(ctx, a, dir, stamp) {
  const name = `g2886-busy-${stamp}`;
  const file = await watch(ctx, a, dir, name);
  const busyAt = ctx.now();
  a.line(`/busy ${BUSY_S}`);
  await ctx.sleep(2000);
  fire(file);
  await ctx.until(
    () => enqueued(ctx, ID, name).length > 0,
    BUSY_S * 1000,
  );
  const mid = reads(ctx, ID, name).length;
  const queuedMidTurn = ctx.now() - busyAt < BUSY_S * 1000;
  await ctx.until(
    () => reads(ctx, ID, name).length > 0,
    ARRIVE_MS,
  );
  const [first] = reads(ctx, ID, name);
  await ctx.sleep(SETTLE_MS);
  const row = rowFor(ctx, ID, name);
  return {
    queuedMidTurn,
    readsMidTurn: mid,
    reads: reads(ctx, ID, name).length,
    afterTurn: !!first && Date.parse(first.timestamp) >= busyAt + BUSY_S * 1000,
    route: row?.route ?? null,
  };
}

async function lost(ctx, a, dir, stamp) {
  const names = [`g2886-first-${stamp}`, `g2886-behind-${stamp}`];
  const files = [];
  for (const name of names) files.push(await watch(ctx, a, dir, name));
  a.line(`/busy ${HELD_S}`);
  await ctx.sleep(2000);
  files.forEach(fire);
  const handed = () =>
    names.every((n) => enqueued(ctx, ID, n).length > 0);
  await ctx.until(handed, ARRIVE_MS);
  const before = {
    handed: handed(),
    reads: names.map((n) => reads(ctx, ID, n).length),
  };
  a.stop();
  await ctx.until(() => a.state() !== "running", 60000);
  a.resume();
  const running = (await a.running(60000)) != null;
  await ctx.until(
    () => names.every((n) => reads(ctx, ID, n).length > 0),
    AGAIN_MS,
  );
  await ctx.sleep(SETTLE_MS);
  const [leading] = names;
  const sent = enqueued(ctx, ID, leading).map((r) =>
    Date.parse(r.timestamp),
  );
  return {
    ...before,
    running,
    readsAfter: names.map((n) => reads(ctx, ID, n).length),
    sends: sent.length,
    againMs: sent.length > 1 ? sent[1] - sent[0] : null,
  };
}

const since = (ctx) => new Date(ctx.now()).toISOString();

async function draw(ctx, a, screen) {
  const from = since(ctx);
  a.line(`/print ${JSON.stringify(screen).slice(1, -1)}`);
  const shown = () => (ctx.stubLog(ID, { since: from, k: "print" }) ?? []).length;
  if ((await ctx.until(() => shown() > 0, DRAW_MS)) == null)
    throw new Error("screen not drawn: the stub logged no print");
  await ctx.sleep(SHOWN_MS);
}

const auditRows = (ctx) =>
  String(ctx.readBed("state:audit.jsonl") ?? "")
    .split("\n")
    .filter(Boolean)
    .map(parse);

function terminalRefusals(rows, sockets) {
  const tried = new Set(
    sockets.flatMap((s) => {
      const path = new URL(s.url()).pathname;
      const [, id] = /^\/api\/sessions\/([^/]+)\/io$/.exec(path) ?? [];
      return id
        ? [id, ...(/^\d+$/.test(id) ? [":id"] : [])].map(
            (x) => `WS /api/sessions/${x}/io`,
          )
        : [];
    }),
  );
  return rows.filter(
    (e) =>
      e?.principal === "fixture:person" &&
      e.verb === "fixture-scope" &&
      e.outcome === "refused" &&
      e.reason === "fixture_scope" &&
      tried.has(e.detail),
  ).length;
}

const focusState = (page) =>
  page.evaluate(() => ({
    dialogs: document.querySelectorAll("dialog[open]").length,
    focused: document.activeElement?.getAttribute("aria-label") ?? null,
  }));

async function typeAsPerson(ctx, a) {
  const from = since(ctx);
  const auditedBefore = auditRows(ctx).length;
  const page = ctx.page;
  const sockets = [];
  page.on("websocket", (s) => sockets.push(s));
  await ctx.goto(
    page,
    `/agents?project=${encodeURIComponent(a.workspace)}&agent=${encodeURIComponent(ID)}`,
  );
  const terminal = page.getByRole("textbox", { name: "Terminal input" });
  const typedDraft = () => {
    const keys = a
      .typed({ since: from })
      .map((k) => k.text)
      .join("");
    return keys.includes("z") && keys.includes("q");
  };
  let landed = false;
  for (let i = 0; i < TRIES && !landed; i++) {
    await page.evaluate(() => {
      for (const d of document.querySelectorAll("dialog[open]")) d.close();
    });
    if (await terminal.count()) await terminal.focus();
    const ready =
      (await terminal.count()) &&
      (await terminal.evaluate((el) => el === document.activeElement));
    if (!ready) {
      await ctx.sleep(SHOWN_MS);
      continue;
    }
    await page.keyboard.type(DRAFT, { delay: 100 });
    landed = (await ctx.until(typedDraft, KEYS_MS)) != null;
  }
  if (landed) return null;
  const refused = terminalRefusals(
    auditRows(ctx).slice(auditedBefore),
    sockets,
  );
  return { ...(await focusState(page)), refused };
}

async function clearDraft(ctx) {
  await ctx.page.keyboard.press("Escape");
  await ctx.sleep(200);
  await ctx.page.keyboard.press("Escape");
  await ctx.sleep(SHOWN_MS);
  await ctx.goto(ctx.page, "/");
}

const submitted = (ctx, from) =>
  (ctx.stubLog(ID, { since: from, k: "input" }) ?? [])
    .map((x) => String(x.v))
    .filter((t) => t.includes(DRAFT) && !t.startsWith("/print")).length;

async function draft(ctx, a, dir, stamp) {
  const name = `g2886-draft-${stamp}`;
  await draw(ctx, a, SCREENS.empty);
  const file = await watch(ctx, a, dir, name);
  const notTyped = await typeAsPerson(ctx, a);
  if (notTyped) return { notTyped };
  await ctx.sleep(SHOWN_MS);
  const from = since(ctx);
  fire(file);
  await ctx.until(
    () => reads(ctx, ID, name).length > 0,
    ARRIVE_MS,
  );
  await ctx.sleep(SETTLE_MS);
  const row = rowFor(ctx, ID, name);
  const seen = {
    reads: reads(ctx, ID, name).length,
    route: row?.route ?? null,
    typed: a
      .typed({ since: from })
      .map((k) => k.text)
      .join(""),
    submitted: submitted(ctx, from),
  };
  await clearDraft(ctx);
  return seen;
}

const dialogHeld = (ctx, from) =>
  String(ctx.readBed("state:hub/deliveries.jsonl") ?? "")
    .split("\n")
    .map(parse)
    .some(
      (e) =>
        e?.agent === ID &&
        e.outcome === "held" &&
        e.why === "permission" &&
        e.at >= from,
    );

async function dialog(ctx, a, dir, stamp) {
  const name = `g2886-dialog-${stamp}`;
  await draw(ctx, a, SCREENS.empty);
  const file = await watch(ctx, a, dir, name);
  await draw(ctx, a, SCREENS.dialog);
  const from = since(ctx);
  fire(file);
  await ctx.until(() => dialogHeld(ctx, from), ARRIVE_MS);
  await ctx.sleep(HELD_MS);
  const open = {
    held: dialogHeld(ctx, from),
    readsOpen: reads(ctx, ID, name).length,
    typed: typed(ctx, ID, from, name),
  };
  await draw(ctx, a, SCREENS.empty);
  await ctx.until(
    () => reads(ctx, ID, name).length > 0,
    ARRIVE_MS,
  );
  await ctx.sleep(SETTLE_MS);
  return { ...open, reads: reads(ctx, ID, name).length };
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
  state.server = true;
  if (!(await cycle(ctx, server))) return { serverRunning: false };
  await ctx.sleep(5000);
  const before = await ctx.api("/api/server-info").catch(() => null);
  const since = ctx.now();
  const asked = callTool(
    ctx,
    server,
    "server",
    ": gate-2886-restart;",
    "den_restart_server",
    { reason: "gate 2886: one note back" },
  );
  const back = await ctx.until(async () => {
    const i = await ctx.api("/api/server-info").catch(() => null);
    return !!i && i.pid !== before?.pid;
  }, 180000);
  if (back == null)
    return { serverRunning: true, back: false, asked: asked() ?? null };
  const noted = (m) =>
    reads(ctx, "server", m.text).filter((r) => Date.parse(r.timestamp) >= since);
  await ctx.until(
    () => serverRows(ctx, since).some((m) => noted(m).length > 0),
    ARRIVE_MS + 120000,
  );
  await ctx.sleep(180000);
  const told = serverRows(ctx, since).filter((m) => noted(m).length > 0);
  const stuck = ["server", ID].flatMap((id) =>
    outbox(ctx, id)
      .filter((m) => m.state === "handed" || m.state === "waiting")
      .map((m) => ({ agent: id, state: m.state })),
  );
  return {
    serverRunning: true,
    back: true,
    notes: told.length,
    reads: told.reduce((n, m) => n + noted(m).length, 0),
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
  const steps = {
    idle: () => idle(ctx, a, dir, stamp),
    busy: () => busy(ctx, a, dir, stamp),
    lost: () => lost(ctx, a, dir, stamp),
    draft: () => draft(ctx, a, dir, stamp),
    dialog: () => dialog(ctx, a, dir, stamp),
    restart: () => restart(ctx, state),
  };
  for (const [key, step] of Object.entries(steps))
    r[key] = await step().catch((e) => ({
      ...(e?.code ? { code: e.code } : {}),
      error: String(e?.message ?? e).slice(0, 500),
    }));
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
  detail: JSON.stringify(facts ?? null).slice(0, 600),
});

export function expect(cells) {
  const r = cells?.[0]?.result;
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
  const d = r?.draft ?? {};
  const g = r?.dialog ?? {};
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
  rows.push(
    d.notTyped?.refused > 0
      ? {
          clause: clauses[4],
          ok: null,
          skip: "needs-person-terminal",
          detail: `not run: the test person can't open an agent's terminal (Den's audit: ${d.notTyped.refused} refused, fixture_scope)`,
        }
      : row(
          clauses[4],
          d.reads === 1 &&
            d.route === "socket" &&
            d.typed === "" &&
            d.submitted === 0,
          d,
        ),
    row(
      clauses[5],
      g.held === true &&
        g.readsOpen === 0 &&
        g.typed === false &&
        g.reads === 1,
      g,
    ),
  );
  return rows;
}
