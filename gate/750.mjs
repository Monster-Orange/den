import fs from "node:fs";
import { addTester } from "./lib/test-persona.mjs";
import {
  ACTIVATE_LIMIT_MS,
  activateLine,
  judgeActivate,
  startWatch,
} from "./lib/activate-watch.mjs";

export const issue = 750;
export const clauses = [
  "By group beside By project: each group's kit header with its lead marked, opening the group in Hub (a new tab)",
  "Message group opens Hub's composer for <group>/all in a new tab",
  "this Den's agents sit under their group, the rest under Not in a group",
  "an agent whose Hub tools failed to load shows issue 749's tag on its row in the group view, with Restart on the row",
  "no Hub connected: only the line Groups come with Den Hub, with Connect Den Hub, and no group UI",
  "403 groups_not_in_plan and a guest's 403 each show their own line, and no group UI",
  "Den reads the bed's own Hub for groups",
  "hub.groups off: the groups read answers off, and Hub isn't asked",
  "real Hub: By group reads the test group from Hub, its lead marked, and this Den's agents under it",
  "real Hub: Message group opens the test Hub's composer for the group",
  "real Hub: a group message to an agent whose Hub tools failed to load is acked held, and Hub's thread shows exactly the reason Den sent",
  "real Hub: with hub.groups off, the Den reads off and the test Hub sees no groups request",
  "real Hub: hub.groups auto (the default) reads the test group from a Hub whose whoami lists groups.read",
];
export const matrix = { browsers: ["chromium", "webkit"], widths: [1280, 390] };
export const WAIT_MS = {
  testerRunning: 20000,
  agentsRunning: 30000,
  hubIdentity: 20000,
  groupsRead: 20000,
  activate: ACTIVATE_LIMIT_MS,
  heldRestart: 30000,
  mcpFailedPoll: 20000,
  heldMarkPoll: 60000,
  groupsOffSleeps: 2000 + 2000,
};
export const MARGIN_MS = 96000;
export const timeoutMs =
  Object.values(WAIT_MS).reduce((a, b) => a + b, 0) + MARGIN_MS;

const AGENT = "g750-member";
const LEAD_NAME = "Gate Member";
const HUB = "https://hub.example.test/acme";
export const GROUP_UI =
  '[data-by-switch] [data-by="group"], [data-group], [data-group-none]';
const pressed = (sw, k) => (sw ?? []).some(([b, p]) => b === k && p === "true");
const offers = (sw, k) => (sw ?? []).some(([b]) => b === k);

const groupsOk = () => ({
  ok: true,
  state: "ok",
  rule: "advise",
  hub: HUB,
  groupsUrl: `${HUB}/groups`,
  groups: [
    {
      name: "Gate Group",
      slug: "g750-group",
      all: "g750-group/all",
      address: "g750-group/lead",
      lead: { name: LEAD_NAME, kind: "agent", agentId: AGENT, here: true },
      members: [
        {
          role: "build",
          address: "g750-group/build",
          name: LEAD_NAME,
          kind: "agent",
          agentId: AGENT,
          here: true,
        },
      ],
      open: `${HUB}/groups/g750-group`,
      compose: `${HUB}/groups/g750-group?compose=1`,
    },
  ],
});

const SLUG = "g750-check";
const LEAD = "g750-lead";
const HELD = "g750-held";
const WS = "gate-750";
const HELD_REASON = "hub_tools_unavailable";
let D2 = null;

const msg = (e) => String(e?.message ?? e).slice(0, 200);
const fail = (why, detail) => ({ fail: why, why: detail ?? why });

function groupsRead(cli) {
  const r = cli(["hub", "groups", "--fresh"]);
  const line =
    String(r?.out ?? "")
      .trim()
      .split("\n")
      .pop() ?? "";
  try {
    if (r?.code === 0) return JSON.parse(line);
  } catch {
    /* empty */
  }
  return {
    error: `hub groups: ${r?.code}: ${String(r?.all ?? "")
      .trim()
      .slice(0, 200)}`,
  };
}

export function bedGroups(ctx) {
  if (!ctx.cli) return skip("needs-bed-cli", "the bed gives no ctx.cli");
  const now = () => {
    const r = ctx.cli(["config", "hub.groups"]);
    const v = String(r.out ?? "").trim();
    return r.code === 0 && ["auto", "on", "off"].includes(v) ? v : null;
  };
  const was = now();
  if (!was)
    return fail("config", "`config hub.groups` didn't print auto, on or off");
  const set = (v) => ctx.cli(["config", `hub.groups=${v}`]);
  try {
    const on = set("on");
    if (on.code !== 0) return fail("config", `hub.groups=on: ${on.code}`);
    const real = groupsRead(ctx.cli);
    const off = set("off");
    if (off.code !== 0)
      return { real, off: fail("config", `hub.groups=off: ${off.code}`) };
    return { real, off: groupsRead(ctx.cli) };
  } finally {
    ctx.cli(["config", "rm", "hub.groups"]);
    if (now() !== was) set(was);
  }
}
const skip = (why, detail) => ({
  skip: why,
  ...(detail ? { why: detail } : {}),
});

const stepper = (ctx, where) => async (name, f) => {
  const t0 = Date.now();
  try {
    return await f();
  } finally {
    ctx.log?.(`750 ${where}: ${name} ${Date.now() - t0} ms`);
  }
};

export async function heldMark(ctx, read, address, ms) {
  let last = null;
  await poll(
    ctx,
    async () => {
      const rows = await read();
      last = (rows ?? []).find((x) => x.address === address) ?? last;
      return last?.state === "held";
    },
    ms,
    2000,
  );
  return { state: last?.state ?? null, reason: last?.reason ?? null };
}

async function poll(ctx, f, ms, every = 1000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await f().catch(() => null);
    if (v || Date.now() >= end) return v;
    await ctx.sleep(every);
  }
}

function timedActivate(d2) {
  const watch = d2.o?.bed ? startWatch(d2.o) : null;
  const t0 = Date.now();
  let code = null;
  let seen = { controls: [], health: [], load: [] };
  try {
    code = d2.cli(["workspace", "activate", WS], {
      timeout: WAIT_MS.activate,
    }).code;
  } finally {
    if (watch) seen = watch.stop(t0);
  }
  const ms = Date.now() - t0;
  return {
    code,
    ms,
    ...seen,
    ...judgeActivate({ code, ms, controls: seen.controls }),
  };
}

export function keepJournal(ctx, d2) {
  try {
    const text = d2.readBed("state:hub/deliveries.jsonl");
    if (text) fs.writeFileSync(ctx.evidence("750-den2-deliveries.jsonl"), text);
  } catch {
    return;
  }
}

export async function hubLeg(ctx) {
  if (!ctx.den2) return skip("needs-den2", "the bed gives no ctx.den2");
  const step = stepper(ctx, "hub leg");
  let d2;
  try {
    d2 = await step("den2 boot", () =>
      ctx.den2({ product: { testInstall: true } }),
    );
  } catch (e) {
    return skip(
      "needs-den2-person",
      `the second Den could not start signed in: ${msg(e)}`,
    );
  }
  D2 = d2;
  const A = d2.hubs?.a;
  const company = (A?.companies ?? []).find((c) => /^gate-750/.test(String(c)));
  if (!A?.url) return skip("needs-test-hub");
  if (!company)
    return skip(
      "needs-gate-750-company",
      "test Hub A lists no gate-750 company",
    );
  if (!d2.hubConnect) return skip("needs-fixture-connect");
  if (!A.group || !A.groupSend || !A.groupThread)
    return skip(
      "needs-hub-group-fixture",
      "no group / groupSend / groupThread on test Hub A",
    );
  const out = { fixture: "allowed by test fixture", hub: A.url, company };
  try {
    const on = await step("config hub.groups=on", () =>
      d2.cli(["config", "hub.groups=on"]),
    );
    if (on.code !== 0)
      return { ...out, ...fail("config", `hub.groups=on: ${on.code}`) };
    const c = await step("connect", () => d2.hubConnect("a", { company }));
    if (!c?.ok)
      return { ...out, ...fail("connect", c?.why ?? "fixture Connect failed") };
    const mk = await step("workspace create", () =>
      d2.cli(["workspace", "create", WS]),
    );
    const mkSaid = String(mk.all ?? "");
    if (mk.code !== 0 && !/already/i.test(mkSaid))
      return {
        ...out,
        ...fail(
          "project",
          `workspace create ${WS}: ${mk.code} ${mkSaid.trim().slice(0, 160)}`,
        ),
      };
    out.activate = await step("workspace activate", () => timedActivate(d2));
    if (!out.activate.pass)
      return {
        ...out,
        ...fail("project", `workspace activate ${WS}: ${out.activate.why}`),
      };
    addTester(d2);
    const lead = d2.agent(LEAD, { workspace: WS });
    const held = d2.agent(HELD, { workspace: WS });
    lead.start("tester");
    held.start("tester");
    const up = await step("agents running", () =>
      Promise.all([
        lead.running(WAIT_MS.agentsRunning),
        held.running(WAIT_MS.agentsRunning),
      ]),
    );
    if (up.some((x) => x == null))
      return { ...out, ...fail("agents", "the stub agents didn't start") };
    if (!lead.line)
      return {
        ...out,
        ...skip("needs-stub-line", "no ctx.agent(id).line(text)"),
      };
    lead.line("/hubmcp hub_whoami {}");
    held.line("/hubmcp hub_whoami {}");
    if (!lead.hubIdentity || !held.hubIdentity)
      return {
        ...out,
        ...skip("needs-hub-identity", "no ctx.agent(id).hubIdentity()"),
      };
    const [idLead, idHeld] = await step("hub identity", () =>
      Promise.all([
        poll(ctx, () => lead.hubIdentity(), WAIT_MS.hubIdentity),
        poll(ctx, () => held.hubIdentity(), WAIT_MS.hubIdentity),
      ]),
    );
    if (!idLead?.install || !idHeld?.install)
      return {
        ...out,
        ...fail("hub-identity", "Hub doesn't know the stub agents yet"),
      };
    await step("group create", () =>
      A.group(company, SLUG, {
        name: "G750 check",
        leadAgent: `${idLead.install}:${idLead.agentKey}`,
        roles: { held: `${idHeld.install}:${idHeld.agentKey}` },
      }),
    );

    const read = await step("groups read", () =>
      poll(
        ctx,
        async () => {
          const r = groupsRead(d2.cli);
          return r?.state === "ok" && r.groups?.some((g) => g.slug === SLUG)
            ? r
            : null;
        },
        WAIT_MS.groupsRead,
      ),
    );
    const g = read?.groups?.find((x) => x.slug === SLUG) ?? null;
    out.read = {
      state: read?.state ?? null,
      found: !!g,
      leadHere: g?.lead?.here === true && g?.lead?.agentId === LEAD,
      heldHere: !!g?.members?.some(
        (m) => m.agentId === HELD && m.here === true,
      ),
      compose: g?.compose ?? null,
    };

    const want = `${A.url.replace(/\/$/, "")}/${company}/groups/${SLUG}?compose=1`;
    out.compose = {
      want,
      got: g?.compose ?? null,
      origin: new URL(A.url).origin,
    };
    if (g?.compose) {
      const r = await fetch(g.compose, { redirect: "manual" }).catch((e) => ({
        status: msg(e),
      }));
      out.compose.status = r.status;
      out.compose.location = r.headers?.get?.("location") ?? null;
    }

    const back = await step("held restart", async () => {
      await held.restart();
      return held.running(WAIT_MS.heldRestart);
    });
    if (back == null)
      return { ...out, ...fail("agents", "the held agent didn't restart") };
    held.line("/hubmcp-badinit");
    const failed = await step("mcp failed poll", () =>
      poll(
        ctx,
        async () => {
          const ss = await d2.api("/api/sessions");
          const row = (ss?.sessions ?? []).find((x) => x.agent === HELD);
          return Array.isArray(row?.mcpFailed) && row.mcpFailed.length
            ? row.mcpFailed
            : null;
        },
        WAIT_MS.mcpFailedPoll,
      ),
    );
    out.failed = !!failed;
    if (failed) {
      const sent = await A.groupSend(
        company,
        `${SLUG}/all`,
        `gate 750 check ${Date.now()}`,
      );
      out.thread = sent?.thread ?? null;
      out.held = await step("held mark poll", () =>
        heldMark(
          ctx,
          () => A.groupThread(company, sent.thread),
          `${SLUG}/held`,
          WAIT_MS.heldMarkPoll,
        ),
      );
      keepJournal(ctx, d2);
    }

    if (!A.requests)
      out.off = skip("needs-hub-request-count", "no requests() on test Hub A");
    else
      out.off = await step("groups off", async () => {
        const onSince = new Date().toISOString();
        groupsRead(d2.cli);
        await ctx.sleep(WAIT_MS.groupsOffSleeps / 2);
        const onRequests = await A.requests("/api/groups", { since: onSince });
        const off = d2.cli(["config", "hub.groups=off"]);
        if (off.code !== 0)
          return {
            onRequests,
            ...fail("config", `hub.groups=off: ${off.code}`),
          };
        const since = new Date().toISOString();
        const r = groupsRead(d2.cli);
        await ctx.sleep(WAIT_MS.groupsOffSleeps / 2);
        return {
          state: r?.state ?? null,
          onRequests,
          requests: await A.requests("/api/groups", { since }),
        };
      });

    out.auto = await step("groups auto", () => {
      const au = d2.cli(["config", "hub.groups=auto"]);
      if (au.code !== 0) return fail("config", `hub.groups=auto: ${au.code}`);
      const r = groupsRead(d2.cli);
      return {
        state: r?.state ?? null,
        why: r?.why ?? null,
        found: !!r?.groups?.some((g) => g.slug === SLUG),
        ...(r?.error ? { error: r.error } : {}),
      };
    });
  } catch (e) {
    out.error = msg(e);
  }
  return out;
}

export async function setup(ctx) {
  const step = stepper(ctx, "setup");
  const a = ctx.agent(AGENT);
  a.start("tester");
  const s = {
    runMs: await step("tester running", () => a.running(WAIT_MS.testerRunning)),
  };
  try {
    s.bed = await step("bed groups", () => bedGroups(ctx));
  } catch (e) {
    s.bed = { error: msg(e) };
  }
  s.hubLeg = await hubLeg(ctx).catch((e) => ({ error: msg(e) }));
  return s;
}

export async function run(ctx, s) {
  const tag = `${ctx.browser}-${ctx.width}`;
  const out = { ...s, tag };
  const p = await ctx.page.context().newPage();
  let groups = groupsOk();
  try {
    await p.addInitScript(() => {
      try {
        localStorage.setItem("den-agents-by", "group");
      } catch {
        /* empty */
      }
    });
    await p.route("**/api/hub/groups*", (r) => r.fulfill({ json: groups }));
    await p.route("**/api/sessions*", async (r) => {
      if (r.request().method() !== "GET") return r.continue();
      const res = await r.fetch();
      let b = null;
      try {
        b = await res.json();
      } catch {
        return r.fulfill({ response: res });
      }
      for (const x of b?.sessions ?? [])
        if (x.agent === AGENT && x.state === "running")
          x.mcpFailed = [
            { server: "hub", error: "hub (503)", at: new Date().toISOString() },
          ];
      return r.fulfill({ response: res, json: b });
    });

    await ctx.goto(p, "/agents");
    await p
      .locator('[data-group="g750-group"] > [data-group="g750-group"]')
      .waitFor({ timeout: 20000 })
      .catch(() => {});
    await p
      .locator(
        `[data-group="g750-group"] [data-agent] [data-act="tools-restart"]`,
      )
      .waitFor({ timeout: 10000 })
      .catch(() => {});
    out.groups = await p.evaluate((agent) => {
      const h = document.querySelector(
        '[data-group="g750-group"] > [data-group="g750-group"]',
      );
      const g = h?.parentElement;
      const name = h?.querySelector("a[title]");
      const act = h?.querySelector("a[aria-label]");
      const sw = document.querySelector("[data-by-switch]");
      const none = document.querySelector("[data-group-none]");
      const row = g?.querySelector("button[data-id]");
      const wrap = g?.querySelector(`div[data-agent="${agent}"][data-ws]`);
      return {
        switch: sw
          ? [...sw.querySelectorAll("button[data-by]")].map((b) => [
              b.dataset.by,
              b.getAttribute("aria-pressed"),
            ])
          : null,
        lead: h?.querySelector("[data-lead]")?.textContent?.trim() ?? null,
        leadMark: !!h?.querySelector('[data-lead] [aria-hidden="true"]'),
        nameHref: name?.getAttribute("href") ?? null,
        nameTarget: name?.getAttribute("target") ?? null,
        actHref: act?.getAttribute("href") ?? null,
        actTarget: act?.getAttribute("target") ?? null,
        actText: act?.textContent?.trim() ?? null,
        memberRow: !!row && (row.textContent ?? "").length > 0,
        memberInGroup: !!g?.querySelector("button[data-id]") && !!wrap,
        notInGroup: none
          ? (none.firstElementChild?.textContent ?? "").trim()
          : null,
        unreach:
          wrap?.querySelector('[data-mcp-failed="hub"]')?.textContent?.trim() ??
          null,
        restart: !!wrap?.querySelector('button[data-act="tools-restart"]'),
        sideScroll:
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth + 1,
      };
    }, AGENT);
    await ctx.shotOf(p, `by-group-${tag}`);

    const lines = {};
    for (const [k, body] of [
      ["none", { ok: true, state: "none" }],
      ["unavailable", { ok: true, state: "unavailable", hub: HUB }],
      ["refused", { ok: true, state: "refused" }],
    ]) {
      groups = body;
      await ctx.goto(p, "/agents");
      await p
        .locator("[data-note^='groups-']")
        .waitFor({ timeout: 15000 })
        .catch(() => {});
      lines[k] = await p.evaluate((sel) => {
        const n = document.querySelector("[data-note^='groups-']");
        return {
          note: n?.getAttribute("data-note") ?? null,
          text: n?.textContent?.trim() ?? null,
          link: n?.querySelector("a")?.getAttribute("href") ?? null,
          linkText: n?.querySelector("a")?.textContent?.trim() ?? null,
          groupUi: document.querySelectorAll(sel).length,
          byProject: document.querySelectorAll("div[data-ws]:not([data-agent])")
            .length,
        };
      }, GROUP_UI);
      await ctx.shotOf(p, `line-${k}-${tag}`);
      if (k === "none" && lines[k].link) {
        const t0 = Date.now();
        await p.locator("[data-note='groups-hub'] a[href]").click();
        const urlOk = await p
          .waitForURL((u) => u.searchParams.has("settings"), {
            timeout: 15000,
          })
          .then(() => true)
          .catch(() => false);
        const t1 = Date.now();
        lines[k].lands = await p
          .waitForFunction(
            (s) => !!document.querySelector(s),
            'dialog#dn-settings[open] section[data-pane]:not([hidden]) :is([data-entry="agents.hub"], [data-entry^="agents.hub|"], [data-entry^="agents.hub."])',
            { timeout: 15000 },
          )
          .then(() => true)
          .catch(() => false);
        const t2 = Date.now();
        lines[k].click = {
          urlOk,
          urlMs: t1 - t0,
          rowOk: lines[k].lands,
          rowMs: t2 - t1,
          ...(await p
            .evaluate(() => ({
              url: location.href,
              open: !!document.querySelector("dialog#dn-settings[open]"),
              pane:
                document
                  .querySelector(
                    "dialog#dn-settings section[data-pane]:not([hidden])",
                  )
                  ?.getAttribute("data-pane") ?? null,
            }))
            .catch(() => ({ url: null, open: false, pane: null }))),
        };
        await ctx.shotOf(p, `line-none-click-${tag}`);
      }
    }
    out.lines = lines;
  } finally {
    await p.close().catch(() => {});
  }
  return out;
}

function clickText(c) {
  if (!c) return "";
  return `; click: urlOk=${c.urlOk} urlMs=${c.urlMs} rowOk=${c.rowOk} rowMs=${c.rowMs} open=${c.open} pane=${c.pane ?? "none"} url=${c.url}`;
}

export function expect(cells) {
  const list = Array.isArray(cells) ? cells : [{ cell: {}, result: cells }];
  const all = (f) => list.every(({ result }) => f(result ?? {}));
  const say = (f) =>
    list.map(({ result: r }) => `${r?.tag}: ${f(r ?? {})}`).join("; ");
  const shots = (pre) => list.map(({ result: r }) => `${pre}-${r?.tag}`);
  const g = (r) => r.groups ?? {};
  const L = (r, k) => r.lines?.[k] ?? {};
  const rows = [
    {
      clause: clauses[0],
      ok: all(
        (r) =>
          pressed(g(r).switch, "group") &&
          offers(g(r).switch, "project") &&
          g(r).leadMark &&
          (g(r).lead ?? "").includes(LEAD_NAME) &&
          g(r).nameHref === `${HUB}/groups/g750-group` &&
          g(r).nameTarget === "_blank" &&
          !g(r).sideScroll,
      ),
      detail: say(
        (r) =>
          `switch ${JSON.stringify(g(r).switch)}, lead "${g(r).lead}" marked ${g(r).leadMark}, open ${g(r).nameHref} (${g(r).nameTarget}), side scroll ${g(r).sideScroll}`,
      ),
      evidence: shots("by-group"),
    },
    {
      clause: clauses[1],
      ok: all(
        (r) =>
          g(r).actHref === `${HUB}/groups/g750-group?compose=1` &&
          g(r).actTarget === "_blank",
      ),
      detail: say(
        (r) => `"${g(r).actText}" → ${g(r).actHref} (${g(r).actTarget})`,
      ),
      evidence: shots("by-group"),
    },
    {
      clause: clauses[2],
      ok: all((r) => g(r).memberInGroup),
      detail: say(
        (r) =>
          `member in its group ${g(r).memberInGroup}; Not in a group: ${g(r).notInGroup ?? "(none: every row is in a group)"}`,
      ),
      evidence: shots("by-group"),
    },
    {
      clause: clauses[3],
      ok: all((r) => !!g(r).unreach && g(r).restart === true),
      detail: say(
        (r) => `tag "${g(r).unreach}", Restart on the row ${g(r).restart}`,
      ),
      evidence: shots("by-group"),
    },
    {
      clause: clauses[4],
      ok: all(
        (r) =>
          L(r, "none").note === "groups-hub" &&
          L(r, "none").link === "/settings#agents.hub" &&
          L(r, "none").lands === true &&
          L(r, "none").groupUi === 0,
      ),
      detail: say(
        (r) =>
          `"${L(r, "none").text}" → ${L(r, "none").link} (${L(r, "none").lands ? "Settings at the Hub row" : "no Hub row in the Settings pop-up"}); group UI ${L(r, "none").groupUi}; by project ${L(r, "none").byProject}${clickText(L(r, "none").click)}`,
      ),
      evidence: [...shots("line-none"), ...shots("line-none-click")],
    },
    {
      clause: clauses[5],
      ok: all(
        (r) =>
          L(r, "unavailable").note === "groups-plan" &&
          L(r, "unavailable").link === HUB &&
          L(r, "unavailable").groupUi === 0 &&
          L(r, "refused").note === "groups-guest" &&
          L(r, "refused").link === null &&
          L(r, "refused").groupUi === 0,
      ),
      detail: say(
        (r) =>
          `plan "${L(r, "unavailable").text}" → ${L(r, "unavailable").link}; guest "${L(r, "refused").text}"`,
      ),
      evidence: [...shots("line-unavailable"), ...shots("line-refused")],
    },
  ];
  rows.push(...bedRows(list[0]?.result?.bed ?? null));
  rows.push(...hubRows(list[0]?.result?.hubLeg ?? null));
  return rows;
}

export function bedRows(b) {
  const [c7, c8] = [clauses[6], clauses[7]];
  if (!b)
    return [c7, c8].map((clause) => ({
      clause,
      ok: null,
      skip: "needs-bed-groups",
      detail: "the bed's groups step didn't run",
    }));
  if (b.skip)
    return [c7, c8].map((clause) => ({
      clause,
      ok: null,
      skip: b.skip,
      detail: b.why ?? b.skip,
    }));
  if (b.fail || b.error)
    return [c7, c8].map((clause) => ({
      clause,
      ok: false,
      detail: b.fail ? `${b.fail}: ${b.why}` : `error: ${b.error}`,
    }));
  const real = b.real ?? {};
  const said = (r) =>
    r.error ? r.error : `${r.state}${r.why ? ` (${r.why})` : ""}`;
  const rows = [];
  if (real.error)
    rows.push({
      clause: c7,
      ok: false,
      detail: `the bed's Den: ${real.error}`,
    });
  else if (["ok", "unavailable", "refused"].includes(real.state))
    rows.push({ clause: c7, ok: true, detail: `the bed's Hub: ${real.state}` });
  else if (real.state === "rejected")
    rows.push({
      clause: c7,
      ok: false,
      detail: "the bed's Hub refused Den's token (rejected)",
    });
  else
    rows.push({
      clause: c7,
      ok: null,
      skip: real.state === "none" ? "needs-bed-hub" : "needs-hub-groups",
      detail: `the bed's Hub: ${said(real)}`,
    });
  const off = b.off ?? {};
  rows.push(
    off.fail
      ? { clause: c8, ok: false, detail: `${off.fail}: ${off.why}` }
      : {
          clause: c8,
          ok: off.state === "off" && !off.error,
          detail: `the bed's Den with hub.groups off: ${said(off)}`,
        },
  );
  return rows;
}

export function hubRows(h) {
  const rows = hubClauseRows(h);
  if (h?.activate)
    for (const x of rows) x.detail += `; ${activateLine(h.activate)}`;
  return rows;
}

function hubClauseRows(h) {
  const at = (i) => clauses[8 + i];
  const ALL = [0, 1, 2, 3, 4];
  const skipped = (why, detail) =>
    ALL.map((i) => ({ clause: at(i), ok: null, skip: why, detail }));
  if (!h) return skipped("needs-hub-leg", "the leg didn't run");
  if (h.skip) return skipped(h.skip, h.why ?? h.skip);
  if (h.fail || (h.error && !h.read))
    return ALL.map((i) => ({
      clause: at(i),
      ok: false,
      detail: h.fail ? `${h.fail}: ${h.why}` : `error: ${h.error}`,
    }));
  const rows = [];
  const r = h.read ?? {};
  rows.push({
    clause: at(0),
    ok:
      r.state === "ok" &&
      r.found === true &&
      r.leadHere === true &&
      r.heldHere === true,
    detail: `read ${r.state}; group ${r.found ? "found" : "missing"}; lead here ${r.leadHere}; member here ${r.heldHere} (${h.fixture})`,
  });
  const c = h.compose ?? {};
  rows.push({
    clause: at(1),
    ok: !!c.got && c.got === c.want && served(c),
    detail: `compose ${c.got} (want ${c.want}), Hub answered ${c.status}${c.location ? ` → ${c.location}` : ""}`,
  });
  const held = h.held ?? {};
  rows.push(
    h.failed === false
      ? {
          clause: at(2),
          ok: false,
          detail: "the member's Hub tools never showed as failed",
        }
      : {
          clause: at(2),
          ok: held.state === "held" && held.reason === HELD_REASON,
          detail: `thread ${h.thread}: the member's mark ${held.state} "${held.reason}" (want held "${HELD_REASON}")`,
        },
  );
  const off = h.off ?? {};
  rows.push(
    off.skip
      ? { clause: at(3), ok: null, skip: off.skip, detail: off.why ?? off.skip }
      : off.fail
        ? { clause: at(3), ok: false, detail: `${off.fail}: ${off.why}` }
        : {
            clause: at(3),
            ok:
              off.onRequests >= 1 && off.state === "off" && off.requests === 0,
            detail: `groups requests to Hub while on: ${off.onRequests}; read ${off.state} when off; requests since: ${off.requests}`,
          },
  );
  const au = h.auto;
  rows.push(
    !au
      ? { clause: at(4), ok: false, detail: "auto was not read" }
      : au.fail
        ? { clause: at(4), ok: false, detail: `${au.fail}: ${au.why}` }
        : au.state === "off" && au.why === "hub-lacks-groups-read"
          ? {
              clause: at(4),
              ok: null,
              skip: "needs-hub-groups-read",
              detail: "the test Hub's whoami lists no groups.read yet",
            }
          : {
              clause: at(4),
              ok: au.state === "ok" && au.found === true,
              detail: `auto read ${au.error ?? au.state}; group ${au.found ? "found" : "missing"}`,
            },
  );
  if (h.error)
    for (const x of rows)
      if (x.ok === false) x.detail += ` (error: ${h.error})`;
  return rows;
}

function served(c) {
  if (typeof c.status !== "number") return false;
  if (c.status >= 200 && c.status < 300) return true;
  if (c.status < 300 || c.status >= 400 || !c.location) return false;
  try {
    return new URL(c.location, c.origin).origin === c.origin;
  } catch {
    return false;
  }
}

export async function teardown(ctx) {
  try {
    if (ctx.agent(AGENT).state()) ctx.agent(AGENT).remove();
  } finally {
    if (D2) {
      const d = D2;
      D2 = null;
      await d.close().catch(() => {});
    }
  }
}
