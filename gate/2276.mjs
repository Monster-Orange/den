import * as http from "http";
import * as https from "https";
import { addTester } from "./lib/test-persona.mjs";

export const issue = 2276;
export const clauses = [
  "an agent that has Hub's tools is never restarted, through a Hub outage and for 15 minutes after it",
  "an agent started while Hub didn't answer is not restarted during the outage, is restarted once when Hub is back, and then gets Hub's tools",
  "an agent still without Hub's tools after that restart is not restarted again for 15 minutes, and the bell says so once",
];
export const timeoutMs = 1500000;

const OBSERVE_MS = 900000;
const OUTAGE_MS = 90000;
const RESTART_MS = 180000;
const CALL_EVERY_MS = 60000;
const SAMPLE_MS = 5000;
const WS = "gate-2276";
const HAS = "g2276-has";
const LATE = "g2276-late";
const BROKEN = "g2276-broken";
const IDS = [HAS, LATE, BROKEN];
const BELL = "record:hub-tools-list-failed";
const FIXTURE = "allowed by test fixture";

const msg = (e) => String(e?.message ?? e).slice(0, 200);
const bad = (why) => {
  throw new Error(why);
};

function relay() {
  let target = null;
  let down = false;
  const server = http.createServer((req, res) => {
    if (down || !target) return req.socket.destroy();
    const url = new URL(req.url ?? "/", target);
    const headers = { ...req.headers, host: url.host };
    delete headers["accept-encoding"];
    const send = url.protocol === "https:" ? https.request : http.request;
    const up = send(url, { method: req.method, headers }, (from) => {
      if (url.pathname !== "/connect/whoami") {
        res.writeHead(from.statusCode ?? 502, from.headers);
        return from.pipe(res);
      }
      const got = [];
      from.on("data", (c) => got.push(c));
      from.on("end", () => {
        let body = Buffer.concat(got);
        try {
          const j = JSON.parse(body.toString("utf8"));
          delete j.canonical_url;
          body = Buffer.from(JSON.stringify(j));
        } catch {
          body = Buffer.concat(got);
        }
        const out = { ...from.headers, "content-length": String(body.length) };
        delete out["transfer-encoding"];
        res.writeHead(from.statusCode ?? 502, out);
        res.end(body);
      });
    });
    up.on("error", () => req.socket.destroy());
    res.on("close", () => up.destroy());
    req.pipe(up);
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () =>
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        to: (u) => (target = u),
        down: () => {
          down = true;
          server.closeAllConnections();
        },
        up: () => (down = false),
        close: () => {
          server.closeAllConnections();
          return new Promise((r) => server.close(() => r()));
        },
      }),
    ),
  );
}

async function poll(ctx, f, ms, every = 1000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v || Date.now() >= end) return v;
    await ctx.sleep(every);
  }
}

function watcher(ctx, den) {
  const seen = new Map(IDS.map((id) => [id, new Set()]));
  let rows = [];
  const sample = async () => {
    const got = await den.api("/api/sessions").catch(() => null);
    if (!got?.sessions) return;
    rows = got.sessions.filter((x) => IDS.includes(x.agent));
    for (const x of rows) if (x.startedAt) seen.get(x.agent).add(x.startedAt);
  };
  return {
    sample,
    restarts: (id) => Math.max(0, seen.get(id).size - 1),
    row: (id) => rows.find((x) => x.agent === id) ?? null,
    async hold(ms) {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        await sample();
        await ctx.sleep(SAMPLE_MS);
      }
    },
  };
}

async function say(ctx, den, id, line, kind) {
  const since = new Date().toISOString();
  den.agent(id, { workspace: WS }).line(line);
  return poll(
    ctx,
    async () => den.stubLog(id, { since, k: kind }).at(-1)?.v ?? null,
    30000,
  );
}

async function call(ctx, den, id) {
  const v = await say(ctx, den, id, "/hubmcp hub_whoami {}", "hubmcp");
  return {
    answered: !!v,
    ok: v?.status === 200 && !v?.isError,
  };
}

async function start(den, id) {
  const a = den.agent(id, { workspace: WS });
  a.start("tester");
  if ((await a.running(30000)) == null) bad(`${id} didn't start`);
}

async function bells(den) {
  const n = await den.api("/api/notifications");
  const items = [n?.groups, n?.updates?.groups]
    .flatMap((g) => g ?? [])
    .flatMap((g) => g.subjects ?? [])
    .flatMap((s) => s.items ?? []);
  return items.filter((i) => i.subject === `${BELL}:${BROKEN}`).length;
}

export async function setup(ctx) {
  if (!ctx.den2)
    return { skip: "needs-den2", why: "the bed gives no ctx.den2" };
  const proxy = await relay();
  try {
    const den = await ctx.den2({
      product: { testInstall: true },
      connect: { savedHubUrl: proxy.url, mcpRetrySeconds: 10 },
    });
    if (den.hubs?.a?.url) proxy.to(den.hubs.a.url);
    return { proxy, den };
  } catch (e) {
    await proxy.close();
    return {
      skip: "needs-den2-connected",
      why: `a second Den could not start connected: ${msg(e)}`,
    };
  }
}

async function story(ctx, { proxy, den }) {
  const connected = await poll(
    ctx,
    async () => {
      const h = await den.api("/api/hub?rail=1").catch(() => null);
      return h?.state === "connected" ? h : null;
    },
    180000,
    2000,
  );
  if (!connected) bad("the second Den never connected");
  if (new URL(connected.url).origin !== new URL(proxy.url).origin)
    bad("the second Den isn't on the relay's address");
  const mk = den.cli(["workspace", "create", WS]);
  if (mk.code !== 0 && !/already/i.test(String(mk.all)))
    bad(`workspace create: ${mk.code}`);
  if (den.cli(["workspace", "activate", WS]).code !== 0)
    bad("workspace activate failed");
  addTester(den);

  const watch = watcher(ctx, den);
  const out = { has: {}, late: {}, broken: {} };

  await start(den, HAS);
  out.has.hadTools = (await call(ctx, den, HAS)).ok;
  await watch.sample();

  proxy.down();
  await start(den, LATE);
  await start(den, BROKEN);
  await watch.sample();
  const lost = await call(ctx, den, HAS);
  out.has.failedWhileDown = lost.answered && !lost.ok;
  out.late.failedWhileDown = !(await call(ctx, den, LATE)).ok;
  out.broken.failedWhileDown = !(await call(ctx, den, BROKEN)).ok;
  await watch.hold(OUTAGE_MS);
  for (const [k, id] of [
    ["has", HAS],
    ["late", LATE],
    ["broken", BROKEN],
  ])
    out[k].restartsWhileDown = watch.restarts(id);

  proxy.up();
  const since = Date.now();
  await poll(
    ctx,
    async () => {
      await watch.sample();
      return watch.restarts(LATE) > 0 && watch.restarts(BROKEN) > 0;
    },
    RESTART_MS,
    SAMPLE_MS,
  );
  for (const id of [LATE, BROKEN])
    if ((await den.agent(id, { workspace: WS }).running(60000)) == null)
      bad(`${id} isn't running after the restart`);
  out.late.gotTools = (await call(ctx, den, LATE)).ok;
  const refused = await say(
    ctx,
    den,
    BROKEN,
    "/hubmcp-badinit",
    "hubmcp-badinit",
  );
  out.broken.refused = refused?.status ?? null;

  let okAfter = 0;
  let calls = 0;
  while (Date.now() - since < OBSERVE_MS) {
    calls += 1;
    if ((await call(ctx, den, HAS)).ok) okAfter += 1;
    await watch.hold(CALL_EVERY_MS);
  }
  await watch.sample();
  out.observedMs = Date.now() - since;
  out.has.calls = calls;
  out.has.okCalls = okAfter;
  out.has.restarts = watch.restarts(HAS);
  out.late.restarts = watch.restarts(LATE);
  out.broken.restarts = watch.restarts(BROKEN);
  out.broken.stillMissing = !!watch.row(BROKEN)?.mcpFailed?.length;
  out.broken.bells = await bells(den);
  return out;
}

export async function run(ctx, s) {
  if (s.skip) return { skip: s.skip, why: s.why };
  try {
    return { fixture: FIXTURE, ...(await story(ctx, s)) };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function teardown(_ctx, s) {
  s?.proxy?.up();
  await s?.den?.close().catch(() => undefined);
  await s?.proxy?.close().catch(() => undefined);
}

export function expect(r) {
  const res = r ?? {};
  if (res.skip)
    return clauses.map((clause) => ({
      clause,
      ok: null,
      skip: res.skip,
      ...(res.why ? { detail: res.why } : {}),
    }));
  const { has = {}, late = {}, broken = {} } = res;
  const long = res.observedMs >= OBSERVE_MS;
  const quiet = [has, late, broken].every((a) => a.restartsWhileDown === 0);
  const detail = JSON.stringify(
    res.error
      ? { error: res.error }
      : { observedMs: res.observedMs, has, late, broken },
  );
  const oks = [
    long &&
      has.hadTools === true &&
      has.failedWhileDown === true &&
      has.restarts === 0 &&
      has.calls > 0 &&
      has.okCalls === has.calls,
    quiet &&
      late.failedWhileDown === true &&
      late.restarts === 1 &&
      late.gotTools === true,
    long &&
      broken.restarts === 1 &&
      broken.stillMissing === true &&
      broken.bells === 1,
  ];
  return clauses.map((clause, i) => ({ clause, ok: !!oks[i], detail }));
}
