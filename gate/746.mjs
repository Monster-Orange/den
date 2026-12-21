import { dismissLegacyDefault } from "./lib/dismiss-legacy-default.mjs";
import * as os from "os";
import * as path from "path";

export const issue = 746;
export const items = [746];
export const clauses = [
  "Allow in the bell's Needs you row sends the decision to Den (the fixture person's refusal is the answer; nothing runs)",
  "Deny in the bell's Needs you row sends the decision to Den (the fixture person's refusal is the answer; nothing runs)",
];
export const matrix = { browsers: ["chromium"], widths: [1280] };
export const timeoutMs = 180000;

const FIXTURE = "decided by test fixture (Vision ruling 11-22)";
const TAG = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const IDS = { allow: `gate-746-allow-${TAG}`, deny: `gate-746-deny-${TAG}` };
const NOTE = "Issue 746 live check: the test fixture decides this in the bell.";

function projectOf(ctx, id) {
  try {
    return JSON.parse(ctx.readBed(`state:agents/${id}.json`) || "{}").workspace;
  } catch {
    return null;
  }
}

function decideLines(ctx, rid) {
  const text = ctx.readBed("state:audit.jsonl") || "";
  const out = [];
  for (const line of text.split("\n")) {
    if (!line.includes(rid)) continue;
    try {
      const e = JSON.parse(line);
      if (
        (e.verb === "approval-decide" &&
          (e.detail === rid || e.detail.endsWith(`[${rid}]`))) ||
        (e.verb === "fixture-scope" &&
          e.detail === `/api/approvals/${rid}/decide`)
      )
        out.push({
          detail: e.detail,
          actor: e.actor,
          outcome: e.outcome,
          reason: e.reason,
        });
    } catch {
      /* empty */
    }
  }
  return out;
}

function heldIds(ctx) {
  try {
    const j = JSON.parse(ctx.readBed("state:held-writes.json") || "{}");
    const list = Array.isArray(j)
      ? j
      : (j.items ?? j.requests ?? Object.values(j));
    const out = new Map();
    for (const x of list)
      if (x && typeof x.id === "string")
        out.set(x.id, { agent: x.args?.agent ?? null, state: x.state ?? null });
    return out;
  } catch {
    return new Map();
  }
}

function stateOf(ctx, rid) {
  const h = heldIds(ctx).get(rid);
  return h ? (h.state ?? "none") : "not on file";
}

export async function setup(ctx) {
  const made = [];
  for (const id of Object.values(IDS)) {
    ctx.agent(id).start("tester");
    made.push(id);
  }
  const ready = {};
  for (const id of made) ready[id] = await ctx.agent(id).running(20000);
  const own = {};
  for (const id of made) {
    const r = ctx.cli(["agents", "permission", id, "ask"], { timeout: 15000 });
    own[id] =
      r.code === 0
        ? "ask"
        : `failed (${r.code}): ${`${r.out || ""} ${r.err || ""}`.replace(/\s+/g, " ").trim().slice(-160)}`;
  }
  return { made, ready, own };
}

function tokenFile(ctx, id) {
  if (!ctx.listBed(`state:actor-token/${id}`)?.includes("token")) return null;
  const home =
    process.env.DEN_GATE_HOME ||
    path.join(process.env.HOME || os.homedir(), ".den-gate");
  return path.join(home, "actor-token", id, "token");
}

export async function ask(ctx, id) {
  const project = projectOf(ctx, id);
  if (!project) return { project, code: null, err: "no project in its record" };
  const file = tokenFile(ctx, id);
  if (!file)
    return {
      project,
      code: null,
      err: "the stub has no token file of its own",
    };
  const q = (v) => `'${String(v).replace(/'/g, `'\\''`)}'`;
  const bed = ctx.o?.bed || process.cwd();
  const cmd = [
    `cd ${q(bed)} &&`,
    `DEN_ACTOR_TOKEN_FILE=${q(file)}`,
    `perl -e 'alarm 15; exec @ARGV'`,
    q(path.join(bed, "bin", "den-gate")),
    `mcp --workspace ${q(project)}`,
    `--actor ${q(`agent:${id}`)} --call agent_mode`,
    q(JSON.stringify({ agent: id, ask: true, note: NOTE })),
  ].join(" ");
  const r = await ctx.agent(id).sh(cmd, 30000);
  return {
    project,
    code: r?.status ?? null,
    err: (r?.err || "").slice(-300),
    out: (r?.out || "").slice(-300),
  };
}

export async function run(ctx, s) {
  const page = ctx.page;
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await ctx.goto(page, "/");
  await dismissLegacyDefault(page);
  const before = heldIds(ctx);
  const asked = {
    allow: await ask(ctx, IDS.allow),
    deny: await ask(ctx, IDS.deny),
  };
  const after = heldIds(ctx);
  const mine = {};
  for (const [rid, { agent }] of after)
    if (!before.has(rid))
      for (const w of ["allow", "deny"]) if (agent === IDS[w]) mine[w] = rid;
  const later = page.locator("#den-ap-later");
  const seen = {};
  for (const which of ["allow", "deny"]) {
    const id = IDS[which];
    if (await later.isVisible().catch(() => false)) await later.click();
    await page.locator("#den-bell").click();
    if (!mine[which]) {
      seen[which] = { rowMs: null, rid: null, noAsk: true };
      await page.keyboard.press("Escape");
      continue;
    }
    const row = page.locator(`[data-ap-row="${mine[which]}"]`);
    const rowMs = await ctx.until(
      async () => (await row.count()) > 0 && (await row.isVisible()),
      20000,
    );
    if (rowMs === null) {
      seen[which] = { rowMs, rid: null };
      await page.keyboard.press("Escape");
      continue;
    }
    const rid = await row.getAttribute("data-ap-row");
    const answered = page.waitForResponse(
      (r) => r.url().includes("/decide") && r.request().method() === "POST",
      { timeout: 15000 },
    );
    await row.locator(`[data-bell="${which}"]`).click();
    const res = await answered.catch(() => null);
    const status = res?.status() ?? null;
    let code = null;
    try {
      code = (await res?.json())?.code ?? null;
    } catch {
      code = null;
    }
    let state = stateOf(ctx, rid);
    await ctx.until(async () => {
      state = stateOf(ctx, rid);
      return state === "pending";
    }, 5000);
    const audit = decideLines(ctx, rid);
    await ctx.shot(`746-${which}`);
    for (let i = 0; i < 3; i++) await page.keyboard.press("Escape");
    const open = page
      .locator(
        'dialog[open] button, [role="dialog"] button, [role="alertdialog"] button',
      )
      .filter({ hasText: /^(OK|Close|Done|Got it)$/i });
    for (const b of await open.all().catch(() => []))
      if (await b.isVisible().catch(() => false))
        await b.click().catch(() => {});
    seen[which] = { rowMs, rid, status, code, state, audit };
  }
  return { ready: s.ready, own: s.own, asked, seen, errors };
}

const REFUSALS = ["fixture_scope", "fixture_cannot_approve"];

function row(r, which, clause) {
  const v = r.seen[which] || {};
  const line = (v.audit || []).find(
    (a) => a.outcome === "refused" && REFUSALS.includes(a.reason),
  );
  const ok =
    v.rowMs !== null &&
    v.rowMs !== undefined &&
    v.status === 403 &&
    REFUSALS.includes(v.code) &&
    v.state === "pending" &&
    !!line &&
    r.errors.length === 0;
  const a = r.asked[which] || {};
  return {
    clause,
    ok,
    evidence: [`746-${which}`],
    detail: `${FIXTURE}. ${IDS[which]} asked (running ${r.ready?.[IDS[which]] ?? "?"}, own mode ${r.own?.[IDS[which]] ?? "?"}, cli ${a.code}, project ${a.project}${a.code ? `, said "${`${a.out || ""} ${a.err || ""}`.replace(/\s+/g, " ").trim().slice(-240)}"` : ""}); bell row ${v.rowMs === null || v.rowMs === undefined ? "never showed" : `after ${v.rowMs} ms`}, request ${v.rid ?? (v.noAsk ? "none: this run's ask made no held write" : "none")}; ${which} reached Den: ${v.status ?? "no request sent"}${v.code ? ` ${v.code}` : ""}; state ${v.state ?? "?"}; audit ${line ? `refused (${line.reason})` : "no refused approval-decide line"}; page errors ${r.errors.length ? r.errors.join(" | ") : "none"}`,
  };
}

export function expect(cells) {
  const r = cells.find((c) => c?.result)?.result ?? {
    seen: {},
    asked: {},
    errors: ["no cell"],
  };
  r.asked = r.asked || {};
  r.asked.allow = r.asked.allow || {};
  r.asked.deny = r.asked.deny || {};
  return [row(r, "allow", clauses[0]), row(r, "deny", clauses[1])];
}

function withdrawOwn(ctx) {
  const mine = new Set(Object.values(IDS));
  for (const [rid, h] of heldIds(ctx)) {
    if (!mine.has(h.agent) || h.state !== "pending") continue;
    const file = tokenFile(ctx, h.agent);
    if (!file) continue;
    const r = ctx.cli(["approvals", "withdraw", rid], {
      timeout: 15000,
      env: { DEN_ACTOR_TOKEN_FILE: file },
    });
    process.stderr.write(
      r.code === 0
        ? `746 teardown: ${h.agent} withdrew ${rid}: ${(r.out || "").trim().slice(-200)}\n`
        : `746 teardown: ${h.agent} couldn't withdraw ${rid}: ${(r.err || r.out || "").trim().slice(-200)}\n`,
    );
  }
}

export async function teardown(ctx) {
  withdrawOwn(ctx);
  for (const id of Object.values(IDS))
    if (ctx.agent(id).state()) ctx.agent(id).remove();
}
