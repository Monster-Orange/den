import { doctorChecks, readJson } from "./lib/read-json.mjs";
export const issue = 666;
export const clauses = [
  "a settings change or write to a loopback address (localhost, *.localhost, 127.x, ::1) is refused, and the address stays as it was",
  "doctor fails a loopback address, with the fix",
  "a browser on the edge alias while the address is wrong is offered \"Make <alias> Den's address\" after the owner's sign-in, not locked out",
];
export const matrix = { browsers: ["chromium"], widths: [1280] };
export const timeoutMs = 180000;

const LOOPS = [
  "https://gate666.localhost",
  "http://localhost:7999",
  "https://127.0.0.2",
  "https://[::1]:7443",
];
const SAYS = /names this machine only/;
const LOOP_HOST = (h) =>
  /^(localhost|.*\.localhost|127\..*|\[?::1\]?|0\.0\.0\.0)$/i.test(h);

const where = (w) =>
  w
    ? { url: w.url ?? null, confirmed: !!w.confirmed, loopback: !!w.loopback }
    : null;

export async function setup() {
  return {};
}

export async function run(ctx) {
  const before = where(await ctx.api("/api/web-url").catch(() => null));

  const tries = [];
  for (const url of LOOPS) {
    for (const path of ["/api/web-url", "/api/web-url/adopt"]) {
      const r = await ctx
        .fetch(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ url }),
        })
        .catch((e) => ({
          status: 0,
          body: { error: String(e?.message ?? e) },
        }));
      tries.push({
        path,
        url,
        status: r.status,
        code: r.body?.code ?? null,
        error: String(r.body?.error ?? "").slice(0, 120),
      });
    }
  }
  const c = await ctx.cli(["web", "url", LOOPS[0], "--json"]);
  const cj = readJson(c, "web url", { codes: [0, 2] });
  const cli = {
    code: c.code,
    said: String(cj?.error ?? JSON.stringify(cj)).slice(0, 160),
  };
  const after = where(await ctx.api("/api/web-url").catch(() => null));

  const d = await ctx.cli(["doctor", "--json"]);
  const row = doctorChecks(d).find((x) => x?.id === "address") ?? null;

  const look = async () => {
    await ctx.goto(ctx.page, "/?settings=server.address");
    return ctx.page
      .evaluate(async () => {
        const r = await fetch("/api/web-url", { credentials: "same-origin" });
        return r.ok ? r.json() : { status: r.status };
      })
      .catch(() => null);
  };
  let here = await look();
  const origin = new URL(ctx.page.url()).origin;
  const onAlias =
    origin.startsWith("https:") &&
    !LOOP_HOST(new URL(origin).hostname) &&
    origin !== (here?.url ?? null);
  let dead = null;
  if (!(here?.offer && here.offer === origin) && onAlias) {
    if (typeof ctx.addressDead === "function") {
      try {
        dead = await ctx.addressDead({ keepSeconds: 30, maxMs: 180000 });
      } catch (e) {
        dead = { error: String(e?.message ?? e).slice(0, 80) };
      }
      if (!dead?.error && !dead?.timedOut) here = await look();
    } else dead = { missing: true };
  }
  let offer = null;
  if (here?.offer && here.offer === origin) {
    offer = { alias: here.offer };
    const out = await ctx.signedOut(ctx.browser, ctx.width);
    try {
      await ctx.goto(out.page, "/");
      offer.signinOffer = !!(await ctx.until(
        async () => (await out.page.locator("#den-signin-offer").count()) > 0,
        15000,
      ));
      offer.signinTitle = offer.signinOffer
        ? (
            (await out.page.locator("#den-offer-title").textContent()) ?? ""
          ).trim()
        : "";
      await ctx.shotOf(out.page, "666-signin-offer");
    } finally {
      await out.page
        .context()
        .close()
        .catch(() => {});
    }
    await ctx.goto(ctx.page, "/?settings=server.address");
    const adoptAct = `server.address|adopt|${here.offer}`;
    const btn = ctx.page.locator(`dialog[open] [data-dn-action="${adoptAct}"]`);
    offer.shown = await btn
      .waitFor({ timeout: 15000 })
      .then(() => true)
      .catch(() => false);
    offer.label = offer.shown ? ((await btn.textContent()) ?? "").trim() : "";
    offer.signedIn = await ctx.page
      .evaluate(async () => {
        const r = await fetch("/api/session", { credentials: "same-origin" });
        return !!(await r.json().catch(() => ({}))).signedIn;
      })
      .catch(() => false);
    await ctx.shot("666-offer");
  }

  const seen = {
    before,
    after,
    tries,
    cli,
    row: row
      ? {
          status: row.status,
          code: row.code ?? null,
          settings: row.settings ?? null,
          fix: row.fix ?? null,
          ask: !!row.ask,
        }
      : null,
    origin,
    here: here
      ? {
          url: here.url ?? null,
          loopback: !!here.loopback,
          offer: here.offer ?? null,
        }
      : null,
    onAlias,
    ...(dead ? { dead } : {}),
    offer,
  };
  ctx.log?.(`666: ${JSON.stringify(seen)}`);
  return seen;
}

export function expect(cells) {
  const r = (Array.isArray(cells) ? cells[0]?.result : cells) ?? {};
  const tries = r.tries ?? [];
  const agentOnly = tries.length > 0 && tries.every((t) => t.status === 403);
  const refused = (t) =>
    t.path === "/api/web-url"
      ? t.status === 400 && SAYS.test(t.error)
      : t.status === 400 && t.code === "not_an_alias";
  const same =
    JSON.stringify(r.before ?? null) === JSON.stringify(r.after ?? null);
  const cliOk = r.cli?.code === 2 && SAYS.test(r.cli?.said ?? "");
  const tryLine = tries
    .map((t) => `${t.path} ${t.url} → ${t.status}${t.code ? " " + t.code : ""}`)
    .join("; ");
  const rows = [
    agentOnly
      ? {
          clause: clauses[0],
          ok: null,
          skip: "needs-person-session",
          detail:
            "every write was refused as an agent's (403), so the loopback rule wasn't reached",
        }
      : {
          clause: clauses[0],
          ok:
            tries.length === LOOPS.length * 2 &&
            tries.every(refused) &&
            cliOk &&
            same,
          detail: `${tryLine}; web url ${LOOPS[0]} → exit ${r.cli?.code}: ${r.cli?.said}; address ${JSON.stringify(r.before)} → ${JSON.stringify(r.after)}`,
        },
  ];
  rows.push(
    !r.before?.loopback
      ? {
          clause: clauses[1],
          ok: null,
          skip: "needs-loopback-address",
          detail: `the bed's address is ${r.before?.url ?? "unset"}, not a loopback name; a check can't make one (every path refuses it)`,
        }
      : {
          clause: clauses[1],
          ok:
            r.row?.status === "fail" &&
            ["loopback", "loopback_alias"].includes(r.row.code) &&
            r.row.settings === "/settings?q=web.url" &&
            (r.row.code === "loopback_alias" ? !!r.row.fix : r.row.ask),
          detail: r.row
            ? `${r.row.status} ${r.row.code}: settings ${r.row.settings}, fix ${r.row.fix ?? "none"}, ask ${r.row.ask}`
            : "no address row in doctor --json",
        },
  );
  const deadSaid = !r.dead
    ? "addressDead not needed or not run"
    : r.dead.missing
      ? "no ctx.addressDead"
      : r.dead.error
        ? `addressDead failed: ${r.dead.error}`
        : `addressDead waited ${r.dead.waitedMs ?? "?"} ms${r.dead.timedOut ? ", timed out" : ""}`;
  rows.push(
    r.offer
      ? {
          clause: clauses[2],
          ok: !!(
            r.offer.signinOffer &&
            r.offer.shown &&
            r.offer.signedIn &&
            r.offer.label.includes(new URL(r.offer.alias).host)
          ),
          detail: `on ${r.offer.alias} (${deadSaid}): signed out, the sign-in page ${r.offer.signinOffer ? `leads with "${r.offer.signinTitle}"` : "has no offer"}; signed in ${r.offer.signedIn ? "yes" : "no"}, Settings ${r.offer.shown ? `shows "${r.offer.label}"` : "has no offer"}`,
          evidence: ["666-signin-offer", "666-offer"],
        }
      : r.dead?.missing
        ? {
            clause: clauses[2],
            ok: null,
            skip: "needs-wrong-address-bed",
            detail:
              "ctx.addressDead is missing, so the address can't be made wrong for a bounded window",
          }
        : !r.onAlias
          ? {
              clause: clauses[2],
              ok: null,
              skip: "needs-edge-alias",
              detail: `the browser is on ${r.origin}, the address is ${r.here?.url ?? "unset"}${r.here?.loopback ? " (loopback)" : ""}, and the server offers ${r.here?.offer ?? "no alias"}. Den offers only an alias that isn't loopback, to a browser on a name other than the address, so a dead address alone can't show it: the bed needs a second edge name that isn't *.localhost (a split-DNS name with the edge's https and proof, on one of its edge routes), with the browser opened on it`,
            }
          : {
              clause: clauses[2],
              ok: false,
              detail: `on ${r.origin} with the address ${r.here?.url ?? "unset"} wrong (${deadSaid}): no offer (the server offers ${r.here?.offer ?? "none"})`,
            },
  );
  return rows;
}
