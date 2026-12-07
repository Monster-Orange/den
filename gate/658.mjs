export const issue = 658;
export const clauses = [
  "after a relaunch that exits before its conversation exists, Resume starts the agent with its handoff as the first prompt, never a 502",
  "a relaunch that exits at once leaves handoff.md in place and the rotation due",
  "with no handoff on file, Resume starts fresh under the same id and says it had nothing to continue",
];
export const timeoutMs = 300000;

const HAND = "gate-658-hand";
const NONE = "gate-658-none";
const BACK_MS = 90000;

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

const recordOf = (ctx, id) => parse(ctx.readBed(`state:agents/${id}.json`));
const files = (id, rel) => `state:agent-files/${id}/${rel}`;

const handoffText = (token) =>
  [
    "## Objective",
    `Gate 658 (${token}): relaunch from this handoff after a start that wrote nothing.`,
    "",
    "## State",
    "The stub wrote this handoff from inside its own session.",
    "",
    "## Open items",
    "None.",
    "",
    "## How to QA",
    "Check that Resume starts from this handoff and never answers 502.",
    "",
    "## Next step",
    "Report the result.",
    "",
  ].join("\n");

async function verb(ctx, ws, id, v, body = {}) {
  const r = await ctx.fetch(
    `/api/workspaces/${encodeURIComponent(ws)}/agents/${encodeURIComponent(id)}/${v}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  const b = parse(r.body) ?? {};
  return {
    status: r.status,
    code: b.code ?? null,
    note: typeof b.note === "string" ? b.note : null,
    fresh: b.fresh === true,
    handoff: b.handoff === true,
    relaunched: b.relaunched === true,
    error: typeof b.error === "string" ? b.error.slice(0, 200) : null,
  };
}

const kept = (ctx, id, token) =>
  (ctx.listBed(files(id, "handoffs")) ?? []).some((n) =>
    (ctx.readBed(files(id, `handoffs/${n}`)) ?? "").includes(token),
  );

async function withHandoff(ctx, id) {
  const a = ctx.agent(id);
  const r = { agent: id };
  r.start = a.start("tester")?.code ?? null;
  r.running = (await a.running(30000)) != null;
  const rec = recordOf(ctx, id);
  r.ws = rec?.workspace ?? null;
  if (!r.running || !r.ws) return r;
  await ctx.sleep(2000);
  const st = (ctx.stubLog(id, { k: "start" }) ?? []).pop();
  const dir = st?.v?.filesDir ?? null;
  if (!dir) {
    r.noDir = true;
    return r;
  }
  r.token = `g658-${Date.now().toString(36)}`;
  const doc = handoffText(r.token).replace(/'/g, "").split("\n").join("\\n");
  r.wrote = (
    await a.sh(`printf '%b' '${doc}' > '${dir}/handoff.md'`, 30000)
  )?.status;
  r.onFile = (ctx.readBed(files(id, "handoff.md")) ?? "").includes(r.token);
  if (!r.onFile) return r;
  a.stop();
  await ctx.until(() => a.state() !== "running", 30000);
  r.firstToken = recordOf(ctx, id)?.resumeToken ?? null;
  const pre = parse(ctx.readBed(files(id, "rotation.json")));
  if (pre && pre.after > 0 && pre.conversation === r.firstToken) {
    const due = JSON.stringify({
      ...pre,
      compactions: Math.max(pre.compactions ?? 0, pre.after),
      due: "compactions",
      dueAt: new Date().toISOString(),
    });
    await a.sh(`printf '%s' '${due}' > '${dir}/rotation.json'`, 30000);
    r.rotated = !!parse(ctx.readBed(files(id, "rotation.json")))?.due;
  }
  const was = parse(ctx.readBed(files(id, "rotation.json")));
  r.rotationBefore = was
    ? { due: was.due ?? null, relaunchWanted: was.relaunchWanted ?? null }
    : null;
  const rotOk = (rot) =>
    r.rotated
      ? !!rot?.due
      : !!rot === !!was &&
        (rot?.due ?? null) === (r.rotationBefore?.due ?? null) &&
        (rot?.relaunchWanted ?? null) ===
          (r.rotationBefore?.relaunchWanted ?? null);
  ctx.stub.nextStart({ mode: "unwritten" });
  r.relaunch = await verb(
    ctx,
    r.ws,
    id,
    "relaunch",
    r.rotated ? {} : { fromHandoff: true },
  );
  r.relaunchToken = recordOf(ctx, id)?.resumeToken ?? null;
  r.relaunchExit = JSON.stringify(
    (ctx.stubLog(id, { k: "exit" }) ?? []).map((x) => x?.v),
  ).slice(0, 120);
  r.backMs = await ctx.until(() => {
    const h = ctx.readBed(files(id, "handoff.md")) ?? "";
    const rot = parse(ctx.readBed(files(id, "rotation.json")));
    return h.includes(r.token) && rotOk(rot);
  }, BACK_MS);
  r.handoffBack = (ctx.readBed(files(id, "handoff.md")) ?? "").includes(
    r.token,
  );
  const rot = parse(ctx.readBed(files(id, "rotation.json")));
  r.rotationOk = rotOk(rot);
  r.rotation = rot
    ? { due: rot.due ?? null, relaunchWanted: rot.relaunchWanted ?? null }
    : null;
  r.resume = await verb(ctx, r.ws, id, "resume");
  r.runningAfter = (await a.running(30000)) != null;
  r.tokenAfter = recordOf(ctx, id)?.resumeToken ?? null;
  r.written = !!ctx.transcriptPath?.(id);
  r.keptAside =
    !(ctx.readBed(files(id, "handoff.md")) ?? "").includes(r.token) &&
    kept(ctx, id, r.token);
  const last = recordOf(ctx, id)?.rotations?.slice(-1)?.[0];
  r.lastRotation = last ? { reason: last.reason ?? null } : null;
  return r;
}

async function noHandoff(ctx, id) {
  const a = ctx.agent(id);
  const r = { agent: id };
  ctx.stub.nextStart({ mode: "unwritten" });
  try {
    r.start = a.start("tester")?.code ?? null;
  } catch (e) {
    r.start = `threw: ${String(e?.message ?? e).slice(0, 120)}`;
  }
  const rec = recordOf(ctx, id);
  r.ws = rec?.workspace ?? null;
  r.firstToken = rec?.resumeToken ?? null;
  if (!r.ws) return r;
  await ctx.until(() => a.state() !== "running", 15000);
  r.firstExit = JSON.stringify(
    (ctx.stubLog(id, { k: "exit" }) ?? []).map((x) => x?.v),
  ).slice(0, 120);
  r.resume = await verb(ctx, r.ws, id, "resume");
  r.runningAfter = (await a.running(30000)) != null;
  r.tokenAfter = recordOf(ctx, id)?.resumeToken ?? null;
  const starts = ctx.stubLog(id, { k: "start" }) ?? [];
  r.starts = starts.length;
  r.lastResumed = starts.length ? starts.at(-1)?.v?.resumed === true : null;
  r.written = !!ctx.transcriptPath?.(id);
  return r;
}

export async function setup() {
  return { hand: fresh(HAND), none: fresh(NONE) };
}

export async function run(ctx, s) {
  const out = { modes: typeof ctx.stub?.nextStart === "function" };
  if (!out.modes) return out;
  out.hand = await withHandoff(ctx, s.hand);
  try {
    ctx.stub.clearNextStart?.();
    ctx.agent(s.hand).remove();
  } catch {
    /* empty */
  }
  out.none = await noHandoff(ctx, s.none);
  ctx.log?.(`658: ${JSON.stringify(out)}`);
  return out;
}

export async function teardown(ctx, s) {
  try {
    ctx.stub?.clearNextStart?.();
  } catch {
    /* empty */
  }
  for (const id of [s?.hand, s?.none]) {
    if (!id) continue;
    try {
      const a = ctx.agent(id);
      if (a.state()) a.remove();
    } catch {
      /* empty */
    }
  }
}

const never502 = (v) => !!v && v.status === 200 && v.code !== "resume_failed";

export function expect(r) {
  const res = r ?? {};
  if (!res.modes)
    return clauses.map((clause) => ({
      clause,
      ok: null,
      skip: "needs-stub-start-modes",
      detail:
        "the bed's stub has no start modes (ctx.stub.nextStart), and it writes its conversation as soon as it starts",
    }));
  const h = res.hand ?? {};
  const n = res.none ?? {};
  const pre = !h.running
    ? `the ${h.agent} stub did not run (start ${h.start})`
    : h.noDir
      ? "the stub's start log has no files folder"
      : !h.onFile
        ? `its handoff was not written (sh ${h.wrote})`
        : null;
  const relaunchSaid = `relaunch ${JSON.stringify(h.relaunch)}, stub exit ${h.relaunchExit} (conversation ${h.firstToken} → ${h.relaunchToken})`;
  const c2 =
    !pre && h.backMs != null && h.handoffBack === true && h.rotationOk === true;
  const c1 =
    !pre &&
    h.backMs != null &&
    never502(h.resume) &&
    (h.resume.relaunched || h.resume.handoff) &&
    h.runningAfter === true &&
    h.written === true &&
    h.keptAside === true;
  const c3 =
    n.ws != null &&
    never502(n.resume) &&
    n.resume?.fresh === true &&
    n.resume?.handoff === false &&
    n.runningAfter === true &&
    !!n.firstToken &&
    n.tokenAfter === n.firstToken &&
    n.starts >= 2 &&
    n.lastResumed === false &&
    n.written === true;
  return [
    {
      clause: clauses[0],
      ok: c1,
      detail:
        pre ??
        `${relaunchSaid}; back ${h.backMs} ms; resume ${JSON.stringify(h.resume)}; running ${h.runningAfter}; conversation ${h.tokenAfter} written ${h.written}; handoff kept aside ${h.keptAside}; last rotation ${JSON.stringify(h.lastRotation)}`,
    },
    {
      clause: clauses[1],
      ok: c2,
      detail:
        pre ??
        `${relaunchSaid}; ${h.rotated ? "rotated first (due on compactions)" : `none due (from its handoff), rotation before ${JSON.stringify(h.rotationBefore)}`}; handoff.md back ${h.handoffBack} (${h.backMs} ms); rotation ${JSON.stringify(h.rotation)}`,
    },
    {
      clause: clauses[2],
      ok: c3,
      detail: !n.ws
        ? `the ${n.agent} agent has no record (start ${n.start})`
        : `first start ${n.start}, exit ${n.firstExit}; resume ${JSON.stringify(n.resume)}; running ${n.runningAfter}; conversation ${n.firstToken} → ${n.tokenAfter}; stub starts ${n.starts}, last resumed ${n.lastResumed}; written ${n.written}`,
    },
  ];
}
