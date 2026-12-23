export const issue = 2474;
export const clauses = [
  "linked to a test Hub with a seeded persona, den agents personas lists it, by persona id, role and origin",
  "unlinked, den agents personas lists no Hub persona and copy-to-hub refuses with hub_unlinked",
  "unlinked, the Personas page shows the how-to-link control to a signed-out reader, by role",
];
export const timeoutMs = 600000;

const SEEDED = { id: "hub.ux-designer", role: "designer" };
const ROW = "agents.personas";
const HINT = `dialog[open] [data-entry="${ROW}|hubhead"]`;
const WAIT_MS = 120000;
const D2S = [];

const msg = (e) => String(e?.message ?? e).slice(0, 200);
const nap = (ms) => new Promise((r) => setTimeout(r, ms));

const post = (ctx, url, body) =>
  ctx.fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

function listed(d2) {
  const r = d2.cli(["agents", "personas", "--json"]);
  let all = null;
  try {
    all = JSON.parse(r.out);
  } catch {
    all = null;
  }
  const hub = (all ?? []).filter((p) => p.origin === "hub");
  return {
    code: r.code,
    read: Array.isArray(all),
    hub: hub.length,
    seeded: hub.filter((p) => p.id === SEEDED.id && p.role === SEEDED.role)
      .length,
  };
}

async function until(read, done) {
  const end = Date.now() + WAIT_MS;
  let got = read();
  while (!done(got) && Date.now() < end) {
    await nap(2000);
    got = read();
  }
  return got;
}

function copyRefusal(d2) {
  const r = d2.cli(["agents", "personas", "copy-to-hub", "--dry-run"]);
  return {
    code: r.code,
    why: /(?:^|\s)(hub_[a-z_]+):/.exec(r.all)?.[1] ?? null,
  };
}

async function control(d2) {
  const { page } = await d2.signedOut("chromium", 1280);
  await d2.goto(page, `/?settings=${ROW}`);
  const head = page.locator(HINT);
  await head.waitFor({ timeout: 20000 }).catch(() => {});
  await head.scrollIntoViewIfNeeded().catch(() => {});
  await d2.shotOf(page, "personas-unlinked");
  return head
    .getByRole("button")
    .and(page.locator(`[data-dn-action="${ROW}|link"]`))
    .count();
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
  const company = (hub.companies ?? []).find((c) =>
    /^gate-2474/.test(String(c)),
  );
  if (!company) return { skip: "needs-test-company" };
  return { url: hub.url, company };
}

export async function run(_ctx, s) {
  if (s.skip) return s;
  const d2 = D2S[0];
  const out = { company: s.company };

  const c = await d2.hubConnect("a", { company: s.company });
  if (!c?.ok) return { ...out, connect: c?.why ?? "fixture Connect failed" };
  out.linked = await until(
    () => listed(d2),
    (l) => l.seeded === 1,
  );

  out.cleared = (await post(d2, "/api/settings", { hub_url: "" })).status;
  try {
    out.unlinked = await until(
      () => listed(d2),
      (l) => l.read && l.hub === 0,
    );
    out.copy = copyRefusal(d2);
    out.control = await control(d2);
  } finally {
    out.restored = (await post(d2, "/api/settings", { hub_url: s.url })).status;
  }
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
  const connect = `connect ${res.connect ?? "ok"}`;
  return [
    {
      clause: clauses[0],
      ok: l?.code === 0 && l.seeded === 1,
      detail: `${connect}, listed ${JSON.stringify(l ?? null)}`,
    },
    {
      clause: clauses[1],
      ok:
        u?.read === true &&
        u.hub === 0 &&
        res.copy?.code === 1 &&
        res.copy.why === "hub_unlinked",
      detail: `${connect}, cleared ${res.cleared}, listed ${JSON.stringify(u ?? null)}, copy ${JSON.stringify(res.copy ?? null)}`,
    },
    {
      clause: clauses[2],
      ok: res.control === 1,
      detail: `${connect}, link control ${res.control ?? null}`,
      evidence: ["personas-unlinked"],
    },
  ];
}
