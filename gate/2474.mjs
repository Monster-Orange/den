export const issue = 2474;
export const clauses = [
  "linked to a test Hub with a seeded persona, the Personas page lists it, by role and persona id",
  "unlinked, the Personas page lists no Hub persona and shows the how-to-link control, by role",
];
export const timeoutMs = 600000;

const SEED = "g2474-seed";
const ROW = "agents.personas";
const HUB_ROW = `li[data-pid="hub.${SEED}"]`;
const HINT = `dialog[open] [data-entry="${ROW}|hubhead"]`;
const D2S = [];

const msg = (e) => String(e?.message ?? e).slice(0, 200);

const post = (ctx, url, body) =>
  ctx.fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

async function hubState(ctx) {
  const r = await ctx.api("/api/hub/personas");
  return r?.hub?.state ?? null;
}

async function seen(ctx, tag) {
  const { page } = await ctx.signedIn("chromium", 1280);
  await ctx.goto(page, `/?settings=${ROW}`);
  const head = page.locator(HINT);
  await head.waitFor({ timeout: 20000 });
  const row = page.locator(HUB_ROW);
  await row.waitFor({ timeout: 5000 }).catch(() => {});
  await head.scrollIntoViewIfNeeded().catch(() => {});
  await ctx.shotOf(page, `personas-${tag}`);
  return {
    rows: await page.locator(`dialog[open] li[data-pid^="hub."]`).count(),
    seeded: await page.getByRole("listitem").and(page.locator(HUB_ROW)).count(),
    link: await head
      .getByRole("button")
      .and(page.locator(`[data-dn-action="${ROW}|link"]`))
      .count(),
  };
}

async function seed(ctx) {
  const made = await post(ctx, "/api/personas", {
    displayName: SEED,
    role: "engineer",
    category: "engineering",
    description: "gate 2474 seed",
    instructions: "gate 2474 seed",
    runtime: "den-claude",
    version: "latest",
    permission: "ask",
    allowedCommands: [],
  });
  const copied = await post(ctx, `/api/personas/${SEED}/copy-to-hub`, {});
  const code = copied.body?.code ?? null;
  await ctx.fetch(`/api/personas/${SEED}`, { method: "DELETE" });
  const read = await post(ctx, "/api/hub/personas/read", {});
  return {
    made: made.status,
    copied: copied.status,
    code,
    read: read.status,
    ok:
      (copied.status === 201 || code === "persona_exists") &&
      read.status === 200,
  };
}

export async function setup(ctx) {
  if (!ctx.den2) return { skip: "needs-den2" };
  let d2;
  try {
    d2 = await ctx.den2({ product: { testInstall: true } });
  } catch (e) {
    return { skip: "needs-den2-person", why: msg(e) };
  }
  D2S.push(d2);
  const hub = d2.hubs?.a;
  if (!hub?.url) return { skip: "needs-test-hub" };
  if (!d2.hubConnect) return { skip: "needs-fixture-connect" };
  const company =
    (hub.companies ?? []).find((c) => /^gate-2474/.test(String(c))) ?? "e2e";
  return { url: hub.url, company };
}

export async function run(_ctx, s) {
  if (s.skip) return s;
  const d2 = D2S[0];
  const out = { company: s.company };

  const cleared = await post(d2, "/api/settings", { hub_url: "" });
  out.cleared = cleared.status;
  out.unlinkedState = await hubState(d2);
  out.unlinked = await seen(d2, "unlinked");

  out.saved = (await post(d2, "/api/settings", { hub_url: s.url })).status;
  const c = await d2.hubConnect("a", { company: s.company });
  if (!c?.ok) return { ...out, connect: c?.why ?? "fixture Connect failed" };
  out.seed = await seed(d2);
  out.linkedState = await hubState(d2);
  out.linked = await seen(d2, "linked");
  return out;
}

export async function teardown() {
  for (const d of D2S.splice(0)) await d.close();
}

export function expect(r) {
  const res = r ?? {};
  if (res.skip)
    return clauses.map((clause) => ({
      clause,
      ok: null,
      skip: res.skip,
      ...(res.why ? { detail: res.why } : {}),
    }));
  const l = res.linked;
  const u = res.unlinked;
  return [
    {
      clause: clauses[0],
      ok: res.linkedState === "ok" && l?.seeded === 1 && res.seed?.ok === true,
      detail: `state ${res.linkedState}, connect ${res.connect ?? "ok"}, seed ${JSON.stringify(res.seed ?? null)}, seeded rows ${l?.seeded}`,
      evidence: ["personas-linked"],
    },
    {
      clause: clauses[1],
      ok: res.unlinkedState === "unlinked" && u?.rows === 0 && u?.link === 1,
      detail: `state ${res.unlinkedState} (cleared ${res.cleared}), hub rows ${u?.rows}, link control ${u?.link}`,
      evidence: ["personas-unlinked"],
    },
  ];
}
