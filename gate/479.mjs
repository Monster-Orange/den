/* eslint-env browser */
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

export const issue = 479;
export const clauses = [
  "Start stops before running a quarantined copy: the Start dialog says why and shows its path, with Start off",
  "the dialog's Copy path copies the path (or selects it, to copy by hand)",
  "Resume refuses with the path, and offers Open Settings › Runtimes at that runtime's row",
  "restart refuses before stopping: the running agent keeps running",
  "nothing was run, and Den never removed the quarantine",
];
export const matrix = { browsers: ["chromium", "webkit"], widths: [1280, 390] };
export const timeoutMs = 240000;

const QUARANTINE = "com.apple.quarantine";
const XATTR = process.env.DEN_GATE_XATTR || "/usr/bin/xattr";

const canQuarantine = () =>
  !!process.env.DEN_GATE_XATTR ||
  (process.platform === "darwin" && fs.existsSync(XATTR));

function stubFolder(ctx, prefix) {
  const e = ctx.evidenceDir;
  const base =
    typeof e === "string" && path.isAbsolute(e)
      ? e
      : typeof e === "function"
        ? e()
        : os.tmpdir();
  fs.mkdirSync(base, { recursive: true });
  return fs.mkdtempSync(path.join(base, prefix));
}

async function agentRow(ctx, ws, id) {
  try {
    const r = await ctx.api(`/api/workspaces/${encodeURIComponent(ws)}/agents`);
    if (!r.ok) return null;
    const row = ((await r.json())?.agents ?? []).find((x) => x.agent === id);
    if (!row) return null;
    return {
      state: row.state ?? null,
      session: row.session?.id ?? null,
      startedAt: row.startedAt ?? null,
    };
  } catch {
    return null;
  }
}

const sameSession = (a, b) =>
  !!a &&
  !!b &&
  (a.session !== null || b.session !== null
    ? a.session === b.session
    : a.startedAt !== null && a.startedAt === b.startedAt);

const listOf = (v) =>
  Array.isArray(v) ? v : Array.isArray(v?.runtimes) ? v.runtimes : [];

function bodyOf(r) {
  const b = r?.body;
  if (b && typeof b === "object") return b;
  try {
    return JSON.parse(String(b ?? ""));
  } catch {
    return {};
  }
}

const postJson = (ctx, p, body) =>
  ctx.fetch(p, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

async function runtimeRow(ctx, ws, id) {
  try {
    const r = await ctx.api(
      `/api/agents/runtimes?workspace=${encodeURIComponent(ws)}`,
    );
    if (!r.ok) return null;
    return listOf(await r.json()).find((x) => x.id === id) ?? null;
  } catch {
    return null;
  }
}

function marked(f) {
  try {
    execFileSync(XATTR, ["-p", QUARANTINE, f], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function ranLines(log) {
  try {
    return fs.readFileSync(log, "utf-8").split("\n").filter(Boolean);
  } catch {
    return [];
  }
}

async function stub(ctx, state, role) {
  const name = `gate479-${role}-${state.tag}`;
  const ctl = await ctx.agent(name);
  const a = { name, id: ctl?.id ?? name, ctl };
  state.made.push(a);
  const r = await ctl.start("tester");
  if (r && typeof r.code === "number" && r.code !== 0)
    throw new Error(
      `${name}: the bed refused to start it (agents.max_concurrent?): ${String(r.all ?? r.err ?? r.out ?? "").slice(0, 200)}`,
    );
  await ctl.running(20000);
  return a;
}

export async function setup(ctx) {
  const state = {
    tag: Date.now().toString(36),
    made: [],
    skip: null,
    error: null,
  };
  if (!canQuarantine()) {
    state.skip = "needs-macos";
    return state;
  }
  try {
    const a = await stub(ctx, state, "run");
    const b = await stub(ctx, state, "stopped");
    await b.ctl.stop();
    let rec = null;
    try {
      rec = JSON.parse((await ctx.readBed(`state:agents/${a.id}.json`)) ?? "");
    } catch {
      rec = null;
    }
    if (!rec?.runtime || !rec?.workspace)
      throw new Error(`${a.id}: its record has no runtime or project`);
    const rt = rec.runtime;
    const ws = rec.workspace;
    const before = await runtimeRow(ctx, ws, rt);
    const prev = before?.source === "workspace" ? (before.path ?? null) : null;
    const bin = before?.path ? path.basename(before.path) : rt;
    const dir = stubFolder(ctx, "gate479-");
    state.dir = dir;
    const file = path.join(dir, bin);
    const log = path.join(dir, "runs.log");
    fs.writeFileSync(
      file,
      `#!/bin/sh\necho "$0 $*" >> '${log}'\necho "9.9.9 (Claude Code) codex gemini grok, a stub of this check"\n`,
      { mode: 0o755 },
    );
    Object.assign(state, {
      runtime: rt,
      ws,
      file,
      log,
      prev,
      a: a.id,
      b: b.id,
    });
    const pin = await postJson(ctx, `/api/agents/runtimes/${rt}/path`, {
      scope: "workspace",
      workspace: ws,
      bin: file,
    });
    if (pin.status !== 200)
      throw new Error(
        `pinning ${rt} to the stub for ${ws}: HTTP ${pin.status} ${JSON.stringify(bodyOf(pin)).slice(0, 200)}`,
      );
    state.pinned = true;
    fs.writeFileSync(log, "");
    execFileSync(XATTR, ["-w", QUARANTINE, "0081;00000000;gate479;", file]);
    const row = await runtimeRow(ctx, ws, rt);
    state.listed = {
      path: row?.path ?? null,
      quarantined: row?.quarantined === true,
    };

    const was = await agentRow(ctx, ws, a.id);
    const r = await postJson(
      ctx,
      `/api/workspaces/${encodeURIComponent(ws)}/agents/${encodeURIComponent(a.id)}/restart`,
      { when: "now" },
    );
    const body = bodyOf(r);
    const now = await agentRow(ctx, ws, a.id);
    await ctx.sleep(4000);
    const later = await agentRow(ctx, ws, a.id);
    state.restart = {
      status: r.status,
      code: body.code ?? null,
      path: body.quarantined?.path ?? null,
      said: String(body.error ?? "").slice(0, 300),
      before: was,
      now,
      later,
    };
  } catch (e) {
    state.error = String(e?.message ?? e).slice(0, 300);
  }
  return state;
}

async function startDialog(ctx, page, s) {
  const out = { shown: false, path: null, copy: 0, copied: null, goOff: null };
  await ctx.goto(page, "/agents");
  await page.locator("#ag-start").click();
  await page.locator("#ag-dlg").waitFor({ timeout: 15000 });
  await page
    .locator("#ag-ws")
    .selectOption(s.ws)
    .catch(() => {});
  await page
    .locator("#ag-runtime")
    .selectOption(s.runtime)
    .catch(() => {});
  const q = page.locator("#ag-dlg [data-quarantined]").first();
  await q.waitFor({ timeout: 15000 }).catch(() => {});
  if (!(await q.count())) return out;
  out.shown = true;
  out.text = ((await q.textContent()) ?? "").trim().slice(0, 300);
  out.path = ((await q.locator(".ag-q-path").textContent()) ?? "").trim();
  out.goOff = Boolean(await page.locator("#ag-go").isDisabled());
  const copy = q.locator("button[data-q-copy]");
  out.copy = await copy.count();
  if (out.copy) {
    out.copyLabel = ((await copy.first().textContent()) ?? "").trim();
    await copy.first().click();
    await ctx.sleep(600);
    out.copied = ((await copy.first().textContent()) ?? "").trim();
  }
  await ctx.shot(`start-${ctx.browser}-${ctx.width}`);
  await page.keyboard.press("Escape").catch(() => {});
  return out;
}

async function resume(ctx, page, s) {
  const out = { button: false, href: null, said: null, row: false };
  await ctx.goto(page, "/agents");
  const fold = page.locator("#agl details[data-stopped]").first();
  await fold.waitFor({ state: "attached", timeout: 15000 }).catch(() => {});
  out.fold = (await fold.count()) > 0;
  if (out.fold && (await fold.getAttribute("open")) === null) {
    await fold.locator(":scope > summary").click();
    out.foldOpened = true;
  }
  const btn = page
    .locator(
      `.agst[data-agent="${s.b}"][data-ws="${s.ws}"] button[data-act="resume"], .agst[data-agent="${s.b}"][data-ws="${s.ws}"] button[data-act="fresh"]`,
    )
    .first();
  const shown = await btn
    .waitFor({ timeout: 15000 })
    .then(() => true)
    .catch(() => false);
  if (!shown) {
    out.hidden = (await btn.count()) > 0;
    return out;
  }
  out.button = true;
  await btn.click();
  const dlg = page.locator("den-busy > .bz-card").first();
  const link = dlg.locator('a.bz-btn.bz-primary[href*="/settings?runtime="]');
  await link.waitFor({ timeout: 20000 }).catch(() => {});
  out.said = ((await dlg.textContent().catch(() => "")) ?? "")
    .trim()
    .slice(0, 400);
  if (!(await link.count())) return out;
  out.href = await link.getAttribute("href");
  out.label = ((await link.textContent()) ?? "").trim();
  await ctx.shot(`resume-${ctx.browser}-${ctx.width}`);
  await page.addInitScript(() => {
    window.__gate479Flashed = [];
    new MutationObserver((ms) => {
      for (const m of ms)
        if (m.target.classList?.contains("dn-flash"))
          window.__gate479Flashed.push(m.target.getAttribute("data-entry"));
    }).observe(document, {
      subtree: true,
      attributes: true,
      attributeFilter: ["class"],
    });
  });
  await link.click();
  await page
    .waitForURL((u) => u.searchParams.has("settings"), { timeout: 15000 })
    .catch(() => {});
  const entry = `agents.runtimes|${s.runtime}`;
  const sel = `dialog#dn-settings[open] [data-entry="${entry}"]`;
  const row = page.locator(sel);
  out.row = await row
    .waitFor({ timeout: 15000 })
    .then(() => true)
    .catch(() => false);
  if (out.row) {
    await page
      .waitForFunction(
        (q) => !!document.querySelector(q)?.contains(document.activeElement),
        sel,
        { timeout: 10000 },
      )
      .catch(() => {});
    Object.assign(
      out,
      await row.evaluate((el, e) => {
        const r = el.getBoundingClientRect();
        let box = el.parentElement;
        while (
          box &&
          box.localName !== "dialog" &&
          !(
            box.scrollHeight > box.clientHeight &&
            /auto|scroll/.test(getComputedStyle(box).overflowY)
          )
        )
          box = box.parentElement;
        const v = (box ?? document.documentElement).getBoundingClientRect();
        return {
          focused: el.contains(document.activeElement),
          inView:
            r.height > 0 && r.top >= v.top - 1 && r.bottom <= v.bottom + 1,
          flashed: (window.__gate479Flashed ?? []).includes(e),
        };
      }, entry),
    );
  }
  out.url = page.url();
  return out;
}

export async function run(ctx, s) {
  const { made: _made, ...rest } = s;
  if (s.skip || s.error) return rest;
  const page = ctx.page;
  const seen = { start: null, resume: null };
  try {
    seen.start = await startDialog(ctx, page, s);
  } catch (e) {
    seen.start = { error: String(e?.message ?? e).slice(0, 200) };
  }
  try {
    seen.resume = await resume(ctx, page, s);
  } catch (e) {
    seen.resume = { error: String(e?.message ?? e).slice(0, 200) };
  }
  seen.ran = ranLines(s.log);
  seen.marked = marked(s.file);
  return { ...rest, seen };
}

export async function teardown(ctx, state) {
  if (state?.pinned)
    await postJson(ctx, `/api/agents/runtimes/${state.runtime}/path`, {
      scope: "workspace",
      workspace: state.ws,
      bin: state.prev ?? null,
    }).catch(() => {});
  for (const a of state?.made ?? []) {
    try {
      await a.ctl.stop?.();
      await (a.ctl.remove ?? a.ctl.dispose ?? a.ctl.close)?.call(a.ctl);
    } catch {
      /* empty */
    }
  }
  const dir = state?.dir;
  if (dir && path.basename(dir).startsWith("gate479-") && fs.existsSync(dir)) {
    if (state.file && path.dirname(state.file) === dir)
      fs.rmSync(state.file, { force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function rows(r, cell) {
  const c = (k, row) => ({ clause: clauses[k], ...row });
  if (r?.skip)
    return clauses.map((_, k) =>
      c(k, {
        ok: null,
        skip: r.skip,
        detail: "com.apple.quarantine is a macOS attribute",
      }),
    );
  if (r?.error)
    return clauses.map((_, k) => c(k, { ok: false, detail: r.error }));
  const where = cell ? `${cell.browser} ${cell.width}: ` : "";
  const st = r.seen?.start ?? {};
  const rs = r.seen?.resume ?? {};
  const re = r.restart ?? {};
  const ran = r.seen?.ran ?? [];
  const ev = (n) => (cell ? [`${n}-${cell.browser}-${cell.width}.png`] : []);
  return [
    c(0, {
      ok: st.shown === true && st.path === r.file && st.goOff === true,
      detail:
        where +
        (st.error
          ? st.error
          : st.shown
            ? `"${st.text}"; path ${st.path}; Start ${st.goOff ? "off" : "on"}`
            : `no quarantine line in the Start dialog (Den lists the copy ${r.listed?.quarantined ? "quarantined" : "not quarantined"})`),
      evidence: ev("start"),
    }),
    c(1, {
      ok:
        st.copy > 0 &&
        !!st.copied &&
        st.copied !== st.copyLabel &&
        st.path === r.file,
      detail:
        where +
        (st.copy
          ? `"${st.copyLabel}" became "${st.copied}"`
          : "no Copy path button"),
      evidence: ev("start"),
    }),
    c(2, {
      ok:
        !!rs.href &&
        rs.href.includes(`runtime=${encodeURIComponent(r.runtime)}`) &&
        String(rs.said ?? "").includes(r.file) &&
        rs.row === true &&
        rs.inView === true &&
        rs.flashed === true &&
        rs.focused === true,
      detail:
        where +
        (rs.error
          ? rs.error
          : !rs.button
            ? rs.hidden
              ? `Resume for ${r.b} is on the page but not shown (the Stopped fold ${rs.fold ? (rs.foldOpened ? "was opened" : "was open") : "wasn't found"})`
              : `no Resume for ${r.b}`
            : rs.href
              ? `"${rs.label}" → ${rs.href}; ${rs.row ? `Settings at its row (${rs.inView ? "in view" : "not in view"}, ${rs.flashed ? "flashed" : "not flashed"}, ${rs.focused ? "focus inside" : "no focus"})` : "no runtime row in Settings"}; the pop-up ${String(rs.said ?? "").includes(r.file) ? "shows" : "doesn't show"} the path`
              : `no Settings action in the pop-up: "${rs.said}"`),
      evidence: ev("resume"),
    }),
    c(3, {
      ok:
        re.status === 409 &&
        re.code === "runtime_quarantined" &&
        re.path === r.file &&
        re.before?.state === "running" &&
        re.now?.state === "running" &&
        re.later?.state === "running" &&
        sameSession(re.before, re.now) &&
        sameSession(re.before, re.later),
      detail:
        `restart: HTTP ${re.status} ${re.code ?? ""} ${re.path ?? ""}; ` +
        `Den lists the agent ${re.before?.state ?? "missing"} before, ${re.now?.state ?? "missing"} right after, ${re.later?.state ?? "missing"} 4 s later; ` +
        (sameSession(re.before, re.now) && sameSession(re.before, re.later)
          ? "the same session"
          : `its session changed (${re.before?.session ?? re.before?.startedAt ?? "?"} → ${re.later?.session ?? re.later?.startedAt ?? "?"})`),
    }),
    c(4, {
      ok: ran.length === 0 && r.seen?.marked === true,
      detail:
        where +
        `${ran.length ? `the stub ran: ${ran.slice(0, 3).join(" | ")}` : "the stub never ran"}; the attribute is ${r.seen?.marked ? "still there" : "gone"}`,
    }),
  ];
}

export function expect(cells) {
  const list = Array.isArray(cells) ? cells : [{ result: cells }];
  const per = list.map((c) => rows(c?.result, c?.cell));
  return clauses.map((clause, k) => {
    const got = per.map((r) => r[k]);
    if (got.every((r) => r.ok === null)) return got[0];
    const ran = got.filter((r) => r.ok !== null);
    return {
      clause,
      ok: ran.every((r) => r.ok === true),
      detail: ran.map((r) => r.detail).join(" | "),
      evidence: ran.flatMap((r) => r.evidence ?? []),
    };
  });
}
