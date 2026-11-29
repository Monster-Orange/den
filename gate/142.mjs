export const issue = 142;
export const clauses = [
  "a permission prompt counts in the badge",
  "an agent that called ask_human, or ended its turn with a question to the person, counts",
  "a plain idle agent's finished turn shows once, in Done (no badge)",
  "Den's Allow-the-update ask counts",
  "opening the agent moves it out of Done, into the seen rows",
  "a held write waiting on the person's Allow counts, and its item goes when it is withdrawn",
];
export const matrix = { browsers: ["chromium"], widths: [1280] };
export const timeoutMs = 180000;

const WAIT_MS = 20000;
const QUESTION = "Shall I merge the branch now?";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function json(ctx, path, init) {
  const r = await ctx.api(path, init);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r.json();
}
const post = (ctx, path, body) =>
  json(ctx, path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

async function ready(p) {
  await p.waitForSelector("#den-bell");
  try {
    await p.locator("#cl-overlay.open").waitFor({ timeout: 2500 });
    await p.click("#cl-close-btn");
    await p
      .locator("#cl-overlay.open")
      .waitFor({ state: "detached", timeout: 5000 });
  } catch {
    /* empty */
  }
}

const itemsOf = (groups) =>
  (groups ?? []).flatMap((g) =>
    (g.subjects ?? []).flatMap((s) => s.items ?? []),
  );

const mine = (a) => (subject) =>
  subject === `agent:${a.id}` ||
  subject === `agent:${a.name}` ||
  String(subject).endsWith(`:${a.name}`);

async function bellFor(ctx, a) {
  const b = await json(ctx, "/api/notifications");
  const is = mine(a);
  const needs = itemsOf(b.groups).filter((n) => is(n.subject));
  const updates = itemsOf(b.updates?.groups).filter((n) => is(n.subject));
  const waiting = (b.waiting ?? []).filter((w) => is(`agent:${w.agent}`));
  const rowOf = (d) => is(`agent:${d.agent}`);
  return {
    done: (b.done ?? []).filter(rowOf),
    seenDone: (b.seenDone ?? []).filter(rowOf),
    unread: b.unread ?? 0,
    updatesCount: b.updates?.count ?? 0,
    needs,
    updates,
    waiting,
    all: b,
  };
}

async function until(ctx, a, ok) {
  const end = Date.now() + WAIT_MS;
  let v = await bellFor(ctx, a);
  while (!ok(v) && Date.now() < end) {
    await sleep(500);
    v = await bellFor(ctx, a);
  }
  return v;
}

async function pageBadge(ctx) {
  if (!ctx.page) return null;
  await ctx.page.goto(new URL("/services", ctx.url).href);
  await ready(ctx.page);
  await ctx.page
    .waitForFunction(
      () => document.querySelector("#den-bell")?.dataset.wired,
      null,
      {
        timeout: WAIT_MS,
      },
    )
    .catch(() => {});
  await sleep(1500);
  return ctx.page.evaluate(() => {
    const b = document.querySelector(".den-bell-n");
    return !b || b.hidden ? "" : (b.textContent ?? "").trim();
  });
}

async function turnEnd(a, answer) {
  for (const line of answer.split("\n").filter(Boolean))
    await a.ctl.print(line);
  await a.ctl.hook("Stop", {
    stop_hook_active: false,
    last_assistant_message: answer,
  });
}

async function done(a) {
  await a.ctl.stop();
}

async function stub(ctx, state, role) {
  const name = `gate142-${role}-${state.tag}`;
  const ctl = await ctx.agent(name);
  const a = { name, id: ctl?.id ?? name, ctl };
  state.made.push(a);
  const r = await ctl.start("tester");
  if (r && typeof r.code === "number" && r.code !== 0)
    throw new Error(
      `${name}: the bed refused to start it (agents.max_concurrent?): ${String(r.all ?? r.err ?? r.out ?? "").slice(0, 200)}`,
    );
  a.runMs = await ctl.running(20000);
  await ctl.sessionStart?.();
  return a;
}

async function postStatus(ctx, path, body) {
  const r = await ctx.api(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  let b = null;
  try {
    b = await r.json();
  } catch {
    /* empty */
  }
  return { status: r.status, body: b };
}

async function heldItem(ctx, id) {
  const b = await json(ctx, "/api/notifications");
  const is = (n) => n.subject === `record:held-${id}`;
  const needs = itemsOf(b.groups).filter(is);
  return {
    unread: b.unread ?? 0,
    needs: needs.length,
    needsUnread: needs.filter((n) => !n.read).length,
    kind: needs[0]?.kind ?? null,
    updates: itemsOf(b.updates?.groups).filter(is).length,
  };
}

async function untilHeld(ctx, id, ok) {
  const end = Date.now() + WAIT_MS;
  let v = await heldItem(ctx, id);
  while (!ok(v) && Date.now() < end) {
    await sleep(500);
    v = await heldItem(ctx, id);
  }
  return v;
}

async function heldWrite(ctx, state) {
  const before = (await json(ctx, "/api/notifications")).unread ?? 0;
  const asked = await postStatus(ctx, "/api/approvals", {
    action: "workspace_create",
    args: { name: `gate142-held-${state.tag}` },
    note: "Issue 142 live check: withdrawn by the check at once; never Allow it.",
  });
  const id = asked.body?.id ?? null;
  if (!id)
    return {
      asked: asked.status,
      code: asked.body?.code ?? null,
      off: asked.body?.code === "approvals_off",
    };
  state.held.push(id);
  const waiting = await untilHeld(ctx, id, (v) => v.needsUnread > 0);
  const badge = await pageBadge(ctx);
  const wd = await postStatus(ctx, `/api/approvals/${id}/withdraw`, {});
  if (wd.status === 200) state.held = state.held.filter((x) => x !== id);
  const gone = await untilHeld(ctx, id, (v) => v.needs + v.updates === 0);
  return {
    asked: asked.status,
    before,
    waiting,
    badge,
    withdraw: wd.status,
    withdrawnState: wd.body?.state ?? null,
    gone,
  };
}

export async function setup(ctx) {
  const settings = await json(ctx, "/api/settings");
  return {
    tag: Date.now().toString(36),
    made: [],
    held: [],
    finishedWasOn: settings?.bell_kinds?.finished === true,
  };
}

export async function run(ctx, state) {
  const seen = {};
  if (!state.finishedWasOn)
    await post(ctx, "/api/settings", { bell_kinds: { finished: true } });

  {
    const before = (await json(ctx, "/api/notifications")).unread ?? 0;
    const a = await stub(ctx, state, "perm");
    await a.ctl.permissionRequest();
    const v = await until(ctx, a, (v) => v.needs.some((n) => !n.read));
    seen.permission = {
      before,
      after: v.unread,
      needs: v.needs.length,
      unreadNeeds: v.needs.filter((n) => !n.read).length,
      waiting: v.waiting.map((w) => w.why),
      badge: await pageBadge(ctx),
      apiUnread: (await bellFor(ctx, a)).unread,
    };
    await done(a);
  }

  {
    const a = await stub(ctx, state, "ask");
    await a.ctl.askHuman(QUESTION);
    const v = await until(ctx, a, (v) => v.needs.some((n) => !n.read));
    seen.askHuman = {
      needs: v.needs.length,
      unreadNeeds: v.needs.filter((n) => !n.read).length,
      waiting: v.waiting.map((w) => w.why),
    };
    await done(a);
  }
  {
    const a = await stub(ctx, state, "turnq");
    await turnEnd(a, `Built it.\n\n${QUESTION}`);
    await a.ctl.idlePrompt();
    const v = await until(ctx, a, (v) => v.needs.some((n) => !n.read));
    seen.endedAsking = {
      needs: v.needs.length,
      unreadNeeds: v.needs.filter((n) => !n.read).length,
      waiting: v.waiting.map((w) => w.why),
    };
    await done(a);
  }

  {
    const a = await stub(ctx, state, "idle");
    state.idle = a;
    const before = (await bellFor(ctx, a)).unread;
    await turnEnd(a, "Built it. All checks pass.");
    await a.ctl.idlePrompt();
    const v = await until(ctx, a, (v) => v.done.length > 0);
    await sleep(2000);
    const w = await bellFor(ctx, a);
    seen.idle = {
      before,
      after: w.unread,
      needs: w.needs.length,
      done: w.done.length,
      updates: w.updates.length,
      waiting: w.waiting.map((x) => x.why),
      sawDone: v.done.length > 0,
    };
  }

  {
    const b = await json(ctx, "/api/notifications");
    const isAsk = (n) =>
      String(n.subject).startsWith("record:den-update-") &&
      n.msg?.key === "bell.m.updateOut";
    seen.updateAsk = {
      needs: itemsOf(b.groups).filter(isAsk).length,
      needsUnread: itemsOf(b.groups).filter((n) => isAsk(n) && !n.read).length,
      updates: itemsOf(b.updates?.groups).filter(isAsk).length,
      older: itemsOf(b.older?.groups).filter(isAsk).length,
    };
    const uc = (await json(ctx, "/api/settings").catch(() => null))
      ?.update_check;
    seen.updateCheck = uc
      ? { everyMinutes: uc.everyMinutes ?? null, last: uc.last ?? null }
      : null;
  }

  seen.held = await heldWrite(ctx, state);

  {
    const a = state.idle;
    const before = await bellFor(ctx, a);
    const link = before.done.find((d) => d.link)?.link;
    let how = "none";
    if (ctx.page && link) {
      await ctx.page.goto(new URL("/services", ctx.url).href);
      await ctx.page.click("#den-bell");
      const row = ctx.page
        .locator(`#den-bell-pop .den-bell-row a[href="${link}"]`)
        .first();
      if (await row.count()) {
        await row.click();
        how = "bell-row";
      } else {
        await ctx.page.goto(new URL(link, ctx.url).href);
        how = "link";
      }
      await ctx.page.bringToFront?.();
    }
    const after = await until(ctx, a, (v) => v.done.length === 0);
    seen.opened = {
      how,
      link: link ?? null,
      beforeDone: before.done.length,
      afterDone: after.done.length,
      afterSeen: after.seenDone.length,
      afterUpdates: after.updates.length,
    };
  }
  return seen;
}

export async function teardown(ctx, state) {
  for (const id of state?.held ?? [])
    await postStatus(ctx, `/api/approvals/${id}/withdraw`, {}).catch(() => {});
  for (const a of state?.made ?? []) {
    try {
      const v = await bellFor(ctx, a);
      for (const n of [...v.needs, ...v.updates])
        if (!n.read) await post(ctx, "/api/notifications/read", { id: n.id });
    } catch {
      /* empty */
    }
    try {
      await a.ctl.stop?.();
      await (a.ctl.remove ?? a.ctl.dispose ?? a.ctl.close)?.call(a.ctl);
    } catch {
      /* empty */
    }
  }
  if (state && !state.finishedWasOn)
    await post(ctx, "/api/settings", { bell_kinds: { finished: null } }).catch(
      () => {},
    );
}

function rows(s) {
  const out = [];
  const p = s?.permission;
  out.push({
    clause: clauses[0],
    ok:
      !!p &&
      p.unreadNeeds > 0 &&
      p.after > p.before &&
      (p.badge === null || p.badge === String(p.apiUnread)),
    detail: JSON.stringify(p ?? null),
  });
  const q = s?.askHuman;
  const t = s?.endedAsking;
  out.push({
    clause: clauses[1],
    ok: !!q && !!t && q.unreadNeeds > 0 && t.unreadNeeds > 0,
    detail: JSON.stringify({ askHuman: q ?? null, endedAsking: t ?? null }),
  });
  const i = s?.idle;
  out.push({
    clause: clauses[2],
    ok:
      !!i &&
      i.needs === 0 &&
      i.waiting.length === 0 &&
      i.done === 1 &&
      i.updates === 0 &&
      i.after <= i.before,
    detail: JSON.stringify(i ?? null),
  });
  const u = s?.updateAsk;
  const any = u ? u.needs + u.updates + u.older : 0;
  out.push(
    !u || any === 0
      ? {
          clause: clauses[3],
          ok: null,
          skip: "needs-pending-update",
          detail: lastCheck(s?.updateCheck),
        }
      : {
          clause: clauses[3],
          ok: u.needs > 0 && u.updates === 0 && u.needsUnread > 0,
          detail: JSON.stringify(u),
        },
  );
  const o = s?.opened;
  out.push({
    clause: clauses[4],
    ok:
      !!o &&
      o.beforeDone > 0 &&
      o.afterDone === 0 &&
      o.afterSeen > 0 &&
      o.afterUpdates === 0,
    detail: JSON.stringify(o ?? null),
  });
  const h = s?.held;
  out.push(
    h?.off
      ? {
          clause: clauses[5],
          ok: null,
          skip: "needs-held-writes-on",
          detail: "the bed turned held writes off (mcp.approvals: false)",
        }
      : {
          clause: clauses[5],
          ok:
            !!h?.waiting &&
            h.waiting.needsUnread === 1 &&
            h.waiting.kind === "decision" &&
            h.waiting.updates === 0 &&
            h.waiting.unread > h.before &&
            (h.badge === null || h.badge === String(h.waiting.unread)) &&
            h.withdraw === 200 &&
            h.withdrawnState === "withdrawn" &&
            h.gone.needs + h.gone.updates === 0 &&
            h.gone.unread < h.waiting.unread,
          detail: JSON.stringify(h ?? null),
        },
  );
  return out;
}

function lastCheck(uc) {
  if (!uc?.last)
    return uc
      ? `no update check has run yet (every ${uc.everyMinutes} min)`
      : "no update check has run on this bed";
  const l = uc.last;
  return `last update check (${l.at}): ${l.did}${l.version ? ` ${l.version}` : ""}${l.why ? `: ${l.why}` : ""}`;
}

export function expect(cells) {
  const list = Array.isArray(cells) ? cells : [{ result: cells }];
  const per = list.map((c) => rows(c?.result));
  return clauses.map((clause, k) => {
    const got = per.map((r) => r[k]);
    if (got.every((r) => r.ok === null)) return got[0];
    const ran = got.filter((r) => r.ok !== null);
    return {
      clause,
      ok: ran.every((r) => r.ok === true),
      detail: ran.map((r) => r.detail).join(" | "),
    };
  });
}
