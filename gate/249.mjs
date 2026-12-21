import fs from "node:fs";
import path from "node:path";
export const issue = 249;
export const clauses = [
  "with Hub connected, an agent's Hub calls go out with that agent's bound token, and the server agent's with the install token",
  "removing the agent revokes its token",
  "an agent approval made with the bound token is recorded on Hub as verified",
];
export const timeoutMs = 180000;
const ID = "gate-249-bound";
const SERVER = "server";

async function rows(ctx) {
  const r = await ctx.api("/api/sessions").catch(() => ({}));
  return Array.isArray(r?.sessions) ? r.sessions : [];
}
const rowOf = async (ctx, id) => (await rows(ctx)).find((x) => x.agent === id);
async function stored(ctx, id) {
  const names = await ctx.listBed("state:hub/agents");
  return Array.isArray(names) ? names.includes(`${id}.json`) : null;
}

const masked = (x) =>
  String(JSON.stringify(x) ?? "")
    .replace(/[A-Za-z0-9+/=_-]{32,}/g, "<masked>")
    .slice(0, 220);

async function diagnose(ctx, a, since) {
  const d = {};
  const hub = await ctx.api("/api/hub").catch((e) => ({ error: e.message }));
  d.hub = masked({
    connected: hub?.connected,
    state: hub?.state,
    error: hub?.error,
  });
  const seen = () => ctx.stubLog(ID, { since }) ?? [];
  d.kinds = seen().map((x) => x.k);
  d.log = seen()
    .filter((x) => /hook|stop|hub|inbox|mcp|start/i.test(x.k))
    .slice(-8)
    .map((x) => `${x.k}=${masked(x.v)}`);
  const at = new Date().toISOString();
  a.line("/hubmcp hub_whoami {}");
  await ctx.until(
    () => ctx.stubLog(ID, { since: at, k: "hubmcp" }).length > 0,
    30000,
  );
  d.call = masked(
    ctx.stubLog(ID, { since: at, k: "hubmcp" }).at(-1)?.v ?? null,
  );
  await ctx.until(async () => (await stored(ctx, ID)) === true, 15000);
  d.afterCall = {
    hubBound: (await rowOf(ctx, ID))?.hubBound ?? null,
    stored: await stored(ctx, ID),
  };
  d.files = masked(await ctx.listBed("state:hub"));
  const doc = String(ctx.cli(["doctor", "--json"])?.all ?? "");
  d.doctor = doc
    .split("\n")
    .filter((line) => /mint|covered|token|reconnect/i.test(line))
    .slice(0, 5)
    .map((line) => masked(line));
  return d;
}

export async function setup(ctx) {
  const hub = await ctx.api("/api/hub").catch(() => ({}));
  const s = { connected: hub?.connected === true };
  if (!s.connected) return s;
  const home = process.env.DEN_GATE_HOME;
  s.cleared = false;
  if (home && /\.den-gate-bed[^/]*$/.test(home)) {
    const mark = path.join(home, "hub", "agents-not-covered.json");
    s.cleared = fs.existsSync(mark);
    fs.rmSync(mark, { force: true });
  }
  const a = ctx.agent(ID);
  s.start = a.start("tester")?.code ?? null;
  s.runMs = await a.running(20000);
  await a.sessionStart?.();
  return s;
}

export async function run(ctx, s) {
  if (!s.connected) return s;
  const r = { ...s };
  const a = ctx.agent(ID);
  r.since = new Date(0).toISOString();
  await a.exit();
  r.boundMs = await ctx.until(
    async () =>
      (await rowOf(ctx, ID))?.hubBound === true &&
      (await stored(ctx, ID)) === true,
    45000,
  );
  r.row = { hubBound: (await rowOf(ctx, ID))?.hubBound ?? null };
  const srv = await rowOf(ctx, SERVER);
  r.server = srv ? { listed: true, hubBound: srv.hubBound ?? null } : null;
  r.storedBefore = await stored(ctx, ID);
  r.diag = await diagnose(ctx, a, r.since);

  await a.stop();
  await ctx.until(() => a.state() !== "running", 20000);
  r.remove = a.remove()?.code ?? null;
  r.goneMs = await ctx.until(
    async () => !(await rowOf(ctx, ID)) && (await stored(ctx, ID)) === false,
    35000,
  );
  r.storedAfter = await stored(ctx, ID);
  return r;
}

export function expect(r) {
  if (!r.connected)
    return clauses.map((clause) => ({ clause, ok: null, skip: "needs-hub" }));
  return [
    {
      clause: clauses[0],
      ok:
        r.boundMs !== null &&
        r.row.hubBound === true &&
        r.storedBefore !== false &&
        (r.server === null || r.server.hubBound !== true),
      detail: `start ${r.start}, running after ${r.runMs} ms; row bound after ${r.boundMs} ms (${r.row.hubBound}); token in the server's store: ${r.storedBefore}; server agent row: ${JSON.stringify(r.server)}; mark cleared ${r.cleared}; diag ${JSON.stringify(r.diag)}`,
    },
    {
      clause: clauses[1],
      ok:
        r.storedBefore === true && r.goneMs !== null && r.storedAfter === false,
      detail: `remove ${r.remove}; row and stored token gone after ${r.goneMs} ms (stored after: ${r.storedAfter}). Hub's side of the revoke is Hub's to show.`,
    },
    {
      clause: clauses[2],
      ok: null,
      skip: "needs-hub-approval-record",
      detail:
        "a stub agent makes no approval, and only Hub's record says verified; the unit test covers it with a fake Hub",
    },
  ];
}

export async function teardown(ctx) {
  const a = ctx.agent(ID);
  if (a.state()) a.remove();
}
