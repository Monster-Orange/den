/* eslint-env browser */
import fs from "node:fs";

export const issue = 160;
export const clauses = [
  "each kind of agent write has a policy: Ask me first or Just do it",
  "ask only when the item is something the person watches or favorited, or it is big or critical",
  "agents decide when to escalate beyond the policy, and say why",
  "settings per install and per project, with permissive defaults",
  "person-only changes to the policy itself always ask",
  "first use: closing a stale or superseded PR after a Hub note (auto unless watched)",
  "first use: agent_import (ask)",
];
export const matrix = { browsers: ["chromium", "webkit"], widths: [1280] };
export const timeoutMs = 90000;
const INSTALL = [
  "agents.approvals_policy",
  "agents.approvals_watch",
  "agents.approvals_critical",
];
const PROJECT = [
  "workspace.approvals_policy",
  "workspace.approvals_watch",
  "workspace.approvals_critical",
];
const AGENT_CLAIM = {
  "x-den-actor": "agent",
  "x-den-mcp-agent": "agent:gate-160-claim",
};

export async function setup(ctx) {
  const before = await ctx.api("/api/settings");
  const s = {
    policy: before?.approvals_policy,
    watch: before?.approvals_watch,
    critical: before?.approvals_critical,
  };
  const claim = await ctx.fetch("/api/settings", {
    method: "POST",
    headers: { "content-type": "application/json", ...AGENT_CLAIM },
    body: JSON.stringify({ approvals_policy: s.policy ?? null }),
  });
  s.claimStatus = claim.status;
  s.claimError = claim.body?.error ?? null;
  s.after = (await ctx.api("/api/settings"))?.approvals_policy;
  return s;
}

const ROW = (id) =>
  `dialog[open] [data-entry="${id}"], dialog[open] [data-entry^="${id}|"]`;
const ONE = (id) => `dialog[open] [data-entry="${id}"]`;

function watchRequests(page) {
  const start = Date.now();
  const seen = new Map();
  const events = {
    request: (r) =>
      seen.set(r, {
        path: new URL(r.url()).pathname,
        from: Date.now() - start,
        to: null,
      }),
    requestfinished: (r) => end(r, "finished"),
    requestfailed: (r) => end(r, "failed"),
  };
  function end(r, how) {
    const q = seen.get(r);
    if (q) Object.assign(q, { to: Date.now() - start, how });
  }
  for (const [name, on] of Object.entries(events)) page.on(name, on);
  return (row) => {
    for (const [name, on] of Object.entries(events)) page.off(name, on);
    return { row, ms: Date.now() - start, requests: [...seen.values()] };
  };
}

async function readRows(ctx, ids) {
  const stop = watchRequests(ctx.page);
  await ctx.goto(ctx.page, `/?settings=${ids[0]}`);
  const drawn = await ctx.page
    .waitForSelector(ROW(ids[0]), { timeout: 15000 })
    .then(() => true)
    .catch(() => false);
  fs.writeFileSync(
    ctx.evidence(`160-requests-${ids[0]}-${ctx.browser}.json`),
    JSON.stringify(stop({ id: ids[0], drawn }), null, 2),
  );
  return ctx.page.evaluate(
    (ids) =>
      Object.fromEntries(
        ids.map((id) => {
          const row = document.querySelector(
            `dialog[open] [data-entry="${id}"], dialog[open] [data-entry^="${id}|"]`,
          );
          return [
            id,
            row
              ? {
                  options: [
                    ...row.querySelectorAll('[role="radiogroup"] input[type="radio"]'),
                  ].map((b) => b.getAttribute("value")),
                  input: !!row.querySelector("input, textarea"),
                }
              : null,
          ];
        }),
      ),
    ids,
  );
}

export async function run(ctx, s) {
  const rows = { ...(await readRows(ctx, INSTALL)) };
  await ctx.page
    .locator(ONE("agents.approvals_policy"))
    .scrollIntoViewIfNeeded()
    .catch(() => {});
  await ctx.shot(`install-policy-${ctx.browser}-${ctx.width}`);
  Object.assign(rows, await readRows(ctx, PROJECT));
  const ws = ctx.page.locator(ONE("workspace.approvals_policy"));
  if (await ws.count()) {
    await ws.scrollIntoViewIfNeeded().catch(() => {});
    await ctx.shot(`project-policy-${ctx.browser}-${ctx.width}`);
  }
  return { ...s, rows };
}

const KINDS = ["ask", "auto"];
export function expect(cells) {
  const all = (f) => cells.every(({ result }) => f(result));
  const r0 = cells[0].result;
  const shots = (p) =>
    cells.map(({ cell }) => `${p}-${cell.browser}-${cell.width}.png`);
  const has = (r, id) => !!r.rows[id];
  return [
    {
      clause: clauses[0],
      ok: all(
        (r) =>
          [...(r.rows["agents.approvals_policy"]?.options ?? [])]
            .sort()
            .join() === KINDS.join(),
      ),
      detail: cells
        .map(
          ({ cell, result }) =>
            `${cell.browser}: ${JSON.stringify(result.rows["agents.approvals_policy"]?.options ?? null)}`,
        )
        .join("; "),
      evidence: shots("install-policy"),
    },
    {
      clause: clauses[1],
      ok:
        all(
          (r) =>
            has(r, "agents.approvals_watch") &&
            has(r, "agents.approvals_critical"),
        ) &&
        Array.isArray(r0.watch) &&
        Array.isArray(r0.critical),
      detail: `watched ${JSON.stringify(r0.watch)}, critical ${JSON.stringify(r0.critical)}; rows shown: ${cells.map(({ cell, result }) => `${cell.browser} ${["agents.approvals_watch", "agents.approvals_critical"].filter((id) => has(result, id)).length}/2`).join(", ")}`,
      evidence: shots("install-policy"),
    },
    {
      clause: clauses[2],
      ok: null,
      skip: "needs-real-agent",
      detail:
        "an escalation is a real agent's own call; the bed's stub agents make none",
    },
    {
      clause: clauses[3],
      ok: all(
        (r) =>
          INSTALL.every((id) => has(r, id)) &&
          PROJECT.every((id) => has(r, id)),
      ),
      detail:
        `install policy ${JSON.stringify(r0.policy)} (unset is notify); ` +
        cells
          .map(
            ({ cell, result }) =>
              `${cell.browser}: install ${INSTALL.filter((id) => has(result, id)).length}/3, project ${PROJECT.filter((id) => has(result, id)).length}/3`,
          )
          .join("; "),
      evidence: [...shots("install-policy"), ...shots("project-policy")],
    },
    {
      clause: clauses[4],
      ok:
        r0.claimStatus === 403 &&
        JSON.stringify(r0.after) === JSON.stringify(r0.policy),
      detail: `an agent's POST /api/settings approvals_policy: ${r0.claimStatus} ${r0.claimError ?? ""}; policy ${JSON.stringify(r0.policy)} → ${JSON.stringify(r0.after)}`,
    },
    {
      clause: clauses[5],
      ok: null,
      skip: "needs-hub",
      detail: "needs a Hub note on a stale pull request",
    },
    {
      clause: clauses[6],
      ok: null,
      skip: "person",
      detail: "agent_import's held write waits on a person's Allow",
    },
  ];
}
