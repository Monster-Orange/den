export const issue = 249;
export const clauses = [
  "with Hub connected, an agent's Hub calls go out with that agent's bound token, and the server agent's with the install token",
  "removing the agent revokes its token",
  "an agent approval made with the bound token is recorded on Hub as verified",
];
export const timeoutMs = 300000;
const ID = "gate-249-bound";
const AUTHOR = "gate-249-author";
const SERVER = "server";
const HUB_CALL = "/hubmcp hub_whoami {}";

async function rows(ctx) {
  const r = await ctx.api("/api/sessions").catch(() => ({}));
  return Array.isArray(r?.sessions) ? r.sessions : [];
}
const rowOf = async (ctx, id) => (await rows(ctx)).find((x) => x.agent === id);
async function stored(ctx, id) {
  const names = await ctx.listBed("state:hub/agents");
  return Array.isArray(names) ? names.includes(`${id}.json`) : null;
}

const field = (text, name) =>
  new RegExp(`"${name}"\\s*:\\s*"([^"]+)"`).exec(text)?.[1] ?? null;

async function hubCall(ctx, id, tool, args) {
  const since = new Date().toISOString();
  ctx.agent(id).line(`/hubmcp ${tool} ${JSON.stringify(args)}`);
  const row = () =>
    ctx
      .stubLog(id, { since, k: "hubmcp" })
      .filter((x) => x.v?.tool === tool)
      .at(-1)?.v;
  await ctx.until(() => !!row(), 30000);
  const v = row();
  const text = String(v?.text ?? v?.err ?? "no answer in 30 s");
  return { ok: v?.status === 200 && !v.isError, text };
}

async function approval(ctx) {
  if (!ctx.hub?.approver) return { skip: "needs-hub-approver-fixture" };
  const failed = (step, r) => ({ failed: `${step}: ${r.text.slice(0, 300)}` });
  const author = ctx.agent(AUTHOR);
  author.start("tester");
  if ((await author.running(20000)) === null)
    return { failed: "the author agent didn't start" };

  const made = await hubCall(ctx, AUTHOR, "hub_artifact_create", {
    kind: "doc",
    title: `gate 249 ${Date.now()}`,
    body: "A doc another agent approves.",
  });
  const slug = made.ok ? field(made.text, "slug") : null;
  if (!slug) return failed("create", made);
  const sent = await hubCall(ctx, AUTHOR, "hub_artifact_status", {
    artifact: slug,
    to: "in_review",
    reason: "Ready for the live check",
    evidence: "live check 249",
  });
  if (!sent.ok) return failed("in review", sent);

  const who = await hubCall(ctx, ID, "hub_whoami", {});
  const install = who.ok ? field(who.text, "install") : null;
  if (!install) return failed("whoami", who);
  await ctx.hub.approver({ install, agentKey: ID });

  const said = await hubCall(ctx, ID, "hub_artifact_approve", {
    artifact: slug,
  });
  if (!said.ok) return failed("approve", said);
  const read = await hubCall(ctx, AUTHOR, "hub_artifact_get", {
    artifact: slug,
  });
  if (!read.ok) return failed("read back", read);
  return {
    held: field(said.text, "held") !== null,
    source: field(read.text, "approval_source"),
    current: /"approved_current"\s*:\s*true/.test(read.text),
  };
}

export async function setup(ctx) {
  const hub = await ctx.api("/api/hub").catch(() => ({}));
  const s = { connected: hub?.connected === true };
  if (!s.connected) return s;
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
  await a.exit();
  a.line(HUB_CALL);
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
  r.approval = await approval(ctx).catch((e) => ({
    failed: String(e?.message ?? e).slice(0, 300),
  }));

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
      detail: `start ${r.start}, running after ${r.runMs} ms; row bound after ${r.boundMs} ms (${r.row.hubBound}); token in the server's store: ${r.storedBefore}; server agent row: ${JSON.stringify(r.server)}`,
    },
    {
      clause: clauses[1],
      ok:
        r.storedBefore === true && r.goneMs !== null && r.storedAfter === false,
      detail: `remove ${r.remove}; row and stored token gone after ${r.goneMs} ms (stored after: ${r.storedAfter}). Hub's side of the revoke is Hub's to show.`,
    },
    r.approval.skip
      ? {
          clause: clauses[2],
          ok: null,
          skip: r.approval.skip,
          detail: "the test Hub has no way to list an agent as an approver",
        }
      : {
          clause: clauses[2],
          ok:
            r.row.hubBound === true &&
            r.approval.held === false &&
            r.approval.source === "agent" &&
            r.approval.current === true,
          detail:
            r.approval.failed ??
            `held for a person: ${r.approval.held}; another agent reads it back from Hub as approved by: ${r.approval.source}, current: ${r.approval.current}`,
        },
  ];
}

export async function teardown(ctx) {
  for (const id of [ID, AUTHOR]) {
    const a = ctx.agent(id);
    if (a.state()) a.remove();
  }
}
