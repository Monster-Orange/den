/* eslint-env browser */
import { doctorChecks, readJson } from "./lib/read-json.mjs";
export const issue = 455;
export const clauses = [
  "Den never prints or links an address before checking it reaches this Den (an identity challenge, not a connect)",
  "the edge port check covers IPv4, IPv6 and the wildcard, on every up",
  "Den picks a working way in itself, with no port question",
  "doctor says whether the address is this Den, and names a busy port's owner and the options",
  "the banner shows once per browser and address, and Edge shows the owner and the two choices",
  "every new string has en/es/ja text",
  "when the edge can't start, every place uses the address that works, and says why once",
  "the route for nginx, Caddy and Traefik is ready to paste (doctor and Edge)",
  "when nothing answers at the address, doctor and the Edge page say Not reachable yet",
];
export const matrix = { browsers: ["chromium", "webkit"], widths: [1440, 390] };
export const timeoutMs = 300000;

const hex = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");

export const readOnly = true;

export async function setup(ctx) {
  const s = {};
  const c = hex();
  const good = await ctx.fetch(`/api/den-identity?c=${c}`);
  const again = await ctx.fetch(`/api/den-identity?c=${c}`);
  const bad = await ctx.fetch("/api/den-identity?c=nope");
  const body = (r) => {
    try {
      return typeof r.body === "string" ? JSON.parse(r.body) : r.body;
    } catch {
      return null;
    }
  };
  s.identity = {
    status: good.status,
    den: body(good)?.den ?? null,
    answerShape: /^[0-9a-f]{64}$/.test(body(good)?.answer ?? ""),
    stable: body(good)?.answer === body(again)?.answer,
    badStatus: bad.status,
  };
  s.address = await ctx.api("/api/edge/address");
  const d = ctx.cli(["doctor", "--json"]);
  const checks = doctorChecks(d);
  const reaches = checks.find((c) => c?.id === "address_reaches");
  s.doctor = {
    code: d.code,
    reaches: reaches?.code ?? null,
    holder: reaches?.holder ?? null,
    lines: checks
      .filter((c) => c?.id === "address" || c?.id === "address_reaches")
      .map(
        (c) =>
          `${c.id}: ${c.status} ${c.code}${c.holder ? ` held by ${JSON.stringify(c.holder)}` : ""}`,
      ),
  };
  s.routes = {};
  for (const kind of ["nginx", "caddy", "traefik"]) {
    const r = ctx.cli(["edge", "route", "--for", kind, "--json"]);
    const route = readJson(r, `edge route --for ${kind}`);
    s.routes[kind] = {
      code: r.code,
      host: route?.host ?? null,
      config: String(route?.config ?? ""),
      err: String(r.err ?? "").trim(),
    };
    ctx.log?.(
      `edge route --for ${kind} --json: exit ${r.code}\n${s.routes[kind].config}\n${s.routes[kind].err}`,
    );
  }
  return s;
}

export async function run(ctx, state) {
  const tag = `${ctx.browser}-${ctx.width}`;
  await ctx.goto(ctx.page, "/edge");
  await ctx.page
    .waitForSelector("#edge-body:not([aria-busy])", { timeout: 15000 })
    .catch(() => {});
  await ctx.sleep(1500);
  const r = await ctx.page.evaluate(() => ({
    card: !!document.querySelector("[data-address-card]"),
    cardText: document.querySelector("[data-address-card]")?.textContent ?? "",
    sub: document.getElementById("edge-sub")?.textContent?.trim() ?? "",
    banner: !!document.querySelector('[data-banner="den-address"]'),
    hScroll:
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth + 1,
  }));
  await ctx.shot(`edge-${tag}`);
  return { ...r, setup: state };
}

export function expect(cells) {
  const s = cells.find((c) => c.result?.setup)?.result.setup ?? {};
  const st = s.address ?? {};
  const held = st.wantedAnswer === "other";
  const unreachable =
    !!st.wanted &&
    st.directOk === true &&
    (st.wantedAnswer === "nothing" || st.wantedAnswer === "unknown");
  const NOT_REACHABLE = /Not reachable yet/;
  const d = (f) =>
    cells
      .map(({ cell, result }) => `${cell.browser}@${cell.width}: ${f(result)}`)
      .join("; ");
  const shots = cells.map(
    ({ cell }) => `edge-${cell.browser}-${cell.width}.png`,
  );
  const routeOk = (k, re) =>
    s.routes?.[k]?.code === 0 && re.test(s.routes[k].config);
  return [
    {
      clause: clauses[0],
      ok:
        s.identity?.status === 200 &&
        s.identity.den === "identity" &&
        s.identity.answerShape &&
        s.identity.stable &&
        s.identity.badStatus === 400 &&
        !!st.address &&
        (st.address === st.wanted
          ? st.wantedAnswer === "den"
          : st.directOk === true),
      detail: `identity ${JSON.stringify(s.identity)}; printed ${st.address} (wanted ${st.wanted}: ${st.wantedAnswer}; direct proven ${st.directOk})`,
    },
    {
      clause: clauses[1],
      ok: null,
      skip: "needs-held-port",
      detail:
        "proven red-first in tests/unit/edge/address-455.test.ts (IPv6-only, v6 wildcard, one interface); the bed's port can't be held without touching it",
    },
    {
      clause: clauses[2],
      ok: !!st.address && (st.wantedAnswer === "den" || st.directOk === true),
      detail: `address ${st.address}, chosen without a question`,
    },
    {
      clause: clauses[3],
      ok: held
        ? s.doctor?.reaches === "port_held" &&
          !!s.doctor.holder &&
          (!(st.owner || st.answeredAs) ||
            s.doctor.holder.pid != null ||
            s.doctor.holder.name != null)
        : ["is_this_den", "not_reachable"].includes(s.doctor?.reaches),
      detail: s.doctor?.lines?.join(" | ") || "no address line in doctor",
    },
    held
      ? {
          clause: clauses[4],
          ok: cells.every(
            ({ result }) =>
              result.card && !result.hScroll && !/· running$/.test(result.sub),
          ),
          detail: d(
            (r) =>
              `card ${r.card}, banner ${r.banner}, side scroll ${r.hScroll}, sub "${r.sub}"`,
          ),
          evidence: shots,
        }
      : {
          clause: clauses[4],
          ok: null,
          skip: "needs-held-port",
          detail:
            d(
              (r) =>
                `no card ${!r.card}, no banner ${!r.banner}, side scroll ${r.hScroll}`,
            ) + " (another server doesn't hold the address here)",
          evidence: shots,
        },
    {
      clause: clauses[5],
      ok: null,
      skip: "needs-language-switch",
      detail:
        "es/ja parity is held by tests (i18n.test.ts, address-455-parts.test.ts)",
    },
    held
      ? {
          clause: clauses[6],
          ok: st.directOk === true && st.address !== st.wanted,
          detail: `wanted ${st.wanted} answers as ${st.answeredAs ?? "something else"}; Den gives ${st.address}`,
        }
      : {
          clause: clauses[6],
          ok: null,
          skip: "needs-held-port",
          detail: `the address works: ${st.wanted}`,
        },
    {
      clause: clauses[7],
      ok:
        routeOk("nginx", /server_name .+;[\s\S]*proxy_pass http:\/\//) &&
        routeOk("caddy", /reverse_proxy /) &&
        routeOk("traefik", /rule: "Host\(`/),
      detail: Object.entries(s.routes ?? {})
        .map(
          ([k, r]) =>
            `${k}: exit ${r.code}, for ${r.host ?? "?"}, ${r.config.length} characters`,
        )
        .join("; "),
    },
    unreachable
      ? {
          clause: clauses[8],
          ok:
            s.doctor?.reaches === "not_reachable" &&
            cells.every(
              ({ result }) =>
                result.card && NOT_REACHABLE.test(result.cardText ?? ""),
            ),
          detail:
            `doctor: ${s.doctor?.lines?.join(" | ") || "no address line"}; ` +
            d(
              (r) =>
                `card ${r.card}, says it ${NOT_REACHABLE.test(r.cardText ?? "")}`,
            ),
          evidence: shots,
        }
      : {
          clause: clauses[8],
          ok: null,
          skip: "needs-unreachable-address",
          detail: `the address answers here (${st.wantedAnswer ?? "not checked"})`,
        },
  ];
}
