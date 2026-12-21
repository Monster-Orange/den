export const issue = 2646;
export const clauses = [
  "/api/sessions carries standing and the conversation number for a standing agent",
  "the Agents page lists that agent and its switch has no Standing view",
];
export const matrix = { browsers: ["chromium"], widths: [1280] };
export const timeoutMs = 120000;

const msg = (e) => String(e?.message ?? e).slice(0, 200);

export async function setup() {
  return { name: `gate2646-${Date.now().toString(36)}`, ctl: null };
}

async function listRow(ctx, name) {
  const r = await ctx.api("/api/sessions");
  return (r?.sessions ?? []).find((s) => s.agent === name) ?? null;
}

export async function run(ctx, state) {
  state.ctl = await ctx.agent(state.name);
  const started = await state.ctl.start("planner");
  if (started && typeof started.code === "number" && started.code !== 0)
    throw new Error(
      `${state.name}: the bed refused to start a standing agent: ${String(started.all ?? "").slice(0, 200)}`,
    );
  await state.ctl.running(30000);
  const row = await listRow(ctx, state.name);
  const out = {
    api: row
      ? { standing: row.standing ?? null, sessionNo: row.sessionNo ?? null }
      : null,
  };
  if (!ctx.page) return { ...out, page: { skip: "needs-page" } };
  try {
    await ctx.goto(ctx.page, "/agents");
    await ctx.page.waitForSelector(`[data-agent="${state.name}"]`, {
      timeout: 20000,
    });
    const keys = await ctx.page.$$eval(
      "[data-by-switch] button[data-by]",
      (bs) => bs.map((b) => b.dataset.by),
    );
    out.page = { shown: !keys.includes("standing"), keys };
    await ctx.shot?.("agents-switch");
  } catch (e) {
    out.page = { shown: false, why: msg(e) };
  }
  return out;
}

export async function teardown(ctx, state) {
  await state?.ctl?.stop();
}

export function expect(cells) {
  const r = cells?.[0]?.result ?? cells ?? {};
  const api = {
    clause: clauses[0],
    ok: r.api?.standing === true && r.api.sessionNo >= 1,
    detail: JSON.stringify(r.api ?? null),
  };
  const page = r.page?.skip
    ? { clause: clauses[1], ok: null, skip: r.page.skip }
    : {
        clause: clauses[1],
        ok: r.page?.shown === true,
        detail: JSON.stringify(r.page ?? null),
      };
  return [api, page];
}
