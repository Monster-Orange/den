export const issue = 2619;
export const clauses = [
  "ending an agent when its pull request merges is off by default",
  "an agent Den ended looks different from one a person stopped",
  "removing an agent with saved work warns first and keeps it when cancelled",
];
export const matrix = { browsers: ["chromium"], widths: [1280] };
export const timeoutMs = 120000;

const msg = (e) => String(e?.message ?? e).slice(0, 200);

export async function setup() {
  return { name: `gate2619-${Date.now().toString(36)}`, ctl: null };
}

async function listRow(ctx, name) {
  const r = await ctx.api("/api/sessions");
  return (r?.sessions ?? []).find((s) => s.agent === name) ?? null;
}

async function warns(ctx, name) {
  const row = `[data-agent="${name}"]`;
  await ctx.goto(ctx.page, "/agents");
  const more = ctx.page.locator(`${row} [data-act="row-more"]`);
  await more.waitFor({ state: "attached", timeout: 20000 });
  const group = ctx.page.locator("details[data-stopped]");
  if ((await group.count()) && (await group.getAttribute("open")) === null)
    await group.locator("summary").click();
  await more.click({ timeout: 20000 });
  await ctx.page.getByRole("menuitem", { name: "Remove", exact: true }).click();
  const dialog = ctx.page.locator("dialog[open]");
  await dialog.waitFor({ timeout: 10000 });
  const named = (await dialog.textContent())?.includes(name) === true;
  await ctx.shot?.("remove-warns");
  await ctx.page.keyboard.press("Escape");
  await ctx.sleep(1000);
  return { named, kept: (await listRow(ctx, name)) !== null };
}

export async function run(ctx, state) {
  const rotation = await ctx.api("/api/agents/rotation");
  const out = { default: rotation?.defaults?.on_pr_merged ?? null };
  state.ctl = await ctx.agent(state.name);
  const started = await state.ctl.start("tester");
  if (started && typeof started.code === "number" && started.code !== 0)
    throw new Error(
      `${state.name}: the bed refused to start it: ${String(started.all ?? "").slice(0, 200)}`,
    );
  await state.ctl.running(30000);
  await ctx.sleep(2000);
  const log = ctx.stubLog(state.name, { k: "start" }) ?? [];
  const dir = log.pop()?.v?.filesDir ?? null;
  if (!dir) throw new Error(`${state.name}: the bed named no files folder`);
  const note = "## Open items\\nfinish it\\n## Next step\\nfinish it\\n";
  out.wrote = (
    await state.ctl.sh(`printf '%b' '${note}' > '${dir}/handoff.md'`, 30000)
  )?.status;
  await state.ctl.stop();
  const row = await ctx.until(async () => {
    const r = await listRow(ctx, state.name);
    return r && r.state !== "running" ? r : null;
  }, 20000);
  const found = await listRow(ctx, state.name);
  out.loses = found?.loses ?? null;
  out.stopped = row !== null;
  if (!ctx.page) return { ...out, page: { skip: "needs-page" } };
  try {
    out.page = await warns(ctx, state.name);
  } catch (e) {
    out.page = { why: msg(e) };
  }
  return out;
}

export async function teardown(ctx, state) {
  await state?.ctl?.stop();
}

export function expect(result) {
  const r = result?.[0]?.result ?? result ?? {};
  return [
    {
      clause: clauses[0],
      ok: r.default === false,
      detail: JSON.stringify({ default: r.default }),
    },
    {
      clause: clauses[1],
      ok: null,
      skip: "needs-merged-pr",
      detail:
        "a bed can't merge a pull request: proved by tests/unit/server/agent-loss-2619.test.ts",
    },
    r.page?.skip
      ? { clause: clauses[2], ok: null, skip: r.page.skip }
      : {
          clause: clauses[2],
          ok:
            Array.isArray(r.loses) &&
            r.loses.length > 0 &&
            r.page?.named === true &&
            r.page.kept === true,
          detail: JSON.stringify({
            wrote: r.wrote,
            loses: r.loses,
            page: r.page,
          }),
        },
  ];
}
