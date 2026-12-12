import * as http from "http";

export const issue = 2461;
export const clauses = [
  "a Den reaching its Hub at an old address, which the Hub names as moved to its own https address, follows it by itself and keeps the same token",
  "the move is taken only after the new address answers the Hub's nonce challenge; a wrong answer leaves the Den on the old address",
  "Den says so in the bell after a move, and says why after a refusal",
];
export const timeoutMs = 600000;

export const HUB_SHAPES =
  "mo-den-hub src/den-link/server/move-routes.ts and src/den-link/core/move.ts at 689a2f89 (Hub 0.2.66, the train/0.2.66 merge)";

const FIXTURE = "allowed by test fixture";
const MOVE_MS = 180000;
const REFUSE_MS = 150000;

const origin = (u) => {
  try {
    return new URL(u).origin;
  } catch {
    return "";
  }
};

const saveHub = (ctx, url) =>
  ctx.fetch("/api/settings", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ hub_url: url }),
  });

const hubOf = (ctx) => ctx.api("/api/hub?rail=1").catch(() => null);

async function bellKeys(ctx) {
  const n = await ctx.api("/api/notifications").catch(() => null);
  return JSON.stringify(n ?? {});
}

function relay(target, tamper) {
  const seen = { whoami: 0, challenge: 0, challengeKeys: [], proof: 0 };
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", async () => {
      try {
        const headers = {};
        for (const [k, v] of Object.entries(req.headers))
          if (!["host", "connection", "content-length"].includes(k))
            headers[k] = String(v);
        const method = req.method ?? "GET";
        const up = await fetch(target + (req.url ?? "/"), {
          method,
          headers,
          ...(method === "GET" || method === "HEAD"
            ? {}
            : { body: Buffer.concat(chunks) }),
        });
        let body = Buffer.from(await up.arrayBuffer());
        const path = new URL(req.url ?? "/", "http://relay.invalid").pathname;
        if (path === "/connect/whoami") seen.whoami += 1;
        if (path === "/connect/token") {
          try {
            const j = JSON.parse(body.toString("utf8"));
            delete j.hub_url;
            delete j.mcp_url;
            body = Buffer.from(JSON.stringify(j));
          } catch {
            seen.tokenUnread = true;
          }
        }
        if (path === "/api/install/move-challenge") {
          seen.challenge += 1;
          try {
            const j = JSON.parse(body.toString("utf8"));
            seen.challengeKeys = Object.keys(j).sort();
            if (tamper && typeof j.answer === "string") {
              j.answer = `${j.answer.split("").reverse().join("")}x`;
              body = Buffer.from(JSON.stringify(j));
            }
          } catch {
            seen.challengeKeys = [];
          }
        }
        const out = {};
        up.headers.forEach((v, k) => {
          if (
            ![
              "content-encoding",
              "content-length",
              "transfer-encoding",
            ].includes(k)
          )
            out[k] = v;
        });
        res.writeHead(up.status, out);
        res.end(body);
      } catch {
        res.writeHead(502);
        res.end();
      }
    });
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () =>
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        seen,
        close: () => new Promise((r) => server.close(() => r())),
      }),
    ),
  );
}

async function openDen(ctx, key, tamper) {
  const hub = ctx.hubs[key];
  const den = await ctx.den2({ product: { testInstall: true } });
  const proxy = await relay(hub.url, tamper);
  return { den, proxy, hub, key };
}

async function leg(x, { waitMs, wantMoved }) {
  const { den, proxy, hub, key } = x;
  const st = (await saveHub(den, proxy.url)).status;
  if (st !== 200) return { ok: false, why: `save ${st}` };
  const c = await den
    .hubConnect(key, {})
    .catch((e) => ({ ok: false, why: String(e?.message ?? e).slice(0, 200) }));
  if (!c?.ok) return { ok: false, why: c?.why ?? "connect failed" };
  const on = await den.until(
    async () => (await hubOf(den))?.state === "connected",
    30000,
  );
  if (on === null) return { ok: false, why: "not connected after Connect" };
  const token = await den.hubTokenSnapshot();
  const before = origin((await hubOf(den))?.url ?? "");
  if (before !== origin(proxy.url))
    return {
      ok: false,
      why: "Connect left the Den on the Hub's own address, not the relay's",
      before,
      seen: proxy.seen,
    };
  const ms = await den.until(
    async () => origin((await hubOf(den))?.url ?? "") === origin(hub.url),
    waitMs,
  );
  if (wantMoved && ms === null)
    return {
      ok: false,
      why: "the Den never followed",
      before,
      seen: proxy.seen,
    };
  if (!wantMoved) await den.sleep(waitMs > 0 ? 1000 : 0);
  const after = origin((await hubOf(den))?.url ?? "");
  const h = await hubOf(den);
  return {
    ok: true,
    before,
    after,
    proxy: origin(proxy.url),
    hubOrigin: origin(hub.url),
    connected: h?.state === "connected",
    tokenAfter: await den.hubTokenStatus(token, key),
    bell: await bellKeys(den),
    moveFile: den.readBed("state:hub/move.json"),
    pendingFile: den.readBed("state:hub/move-pending.json"),
    seen: proxy.seen,
  };
}

export async function setup(ctx) {
  if (!ctx.den2)
    return { skip: "needs-den2", why: "the bed gives no ctx.den2" };
  if (!ctx.hubs?.a?.url) return { skip: "needs-hub", why: "no test Hub" };
  if (!new URL(ctx.hubs.a.url).protocol.startsWith("https"))
    return { skip: "needs-https-hub", why: "the test Hub is not on https" };
  const s = {};
  try {
    s.good = await openDen(ctx, "a", false);
    s.bad = await openDen(ctx, "a", true);
  } catch (e) {
    return {
      skip: "person",
      why: `the second Den could not start signed in: ${String(e?.message ?? e).slice(0, 200)}`,
    };
  }
  if (!s.good.den.hubConnect || !s.good.den.hubTokenSnapshot)
    s.skip = "needs-hub-connect-allow";
  return s;
}

export async function run(_bed, s) {
  if (s.skip) return { skip: s.skip, ...(s.why ? { why: s.why } : {}) };
  return {
    fixture: FIXTURE,
    shapes: HUB_SHAPES,
    moved: await leg(s.good, { waitMs: MOVE_MS, wantMoved: true }),
    refused: await leg(s.bad, { waitMs: REFUSE_MS, wantMoved: false }),
  };
}

export async function teardown(_ctx, s) {
  for (const x of [s?.good, s?.bad]) {
    if (!x) continue;
    await x.proxy.close().catch(() => undefined);
    await x.den.close().catch(() => undefined);
  }
}

const KEYS = ["answer", "expires_at", "nonce"];

export function expect(r) {
  const res = r ?? {};
  if (res.skip)
    return clauses.map((clause) => ({
      clause,
      ok: null,
      skip: res.skip,
      ...(res.why ? { detail: res.why } : {}),
    }));
  const m = res.moved ?? {};
  const f = res.refused ?? {};
  const moved =
    m.ok === true &&
    m.before === m.proxy &&
    m.after === m.hubOrigin &&
    m.connected === true &&
    m.tokenAfter === 200 &&
    !m.pendingFile;
  const shape = JSON.stringify(m.seen?.challengeKeys) === JSON.stringify(KEYS);
  const kept =
    f.ok === true &&
    f.after === f.proxy &&
    f.connected === true &&
    f.tokenAfter === 200 &&
    f.seen?.challenge >= 1;
  return [
    {
      clause: clauses[0],
      ok: moved,
      detail: `from ${m.before} to ${m.after} (Hub at ${m.hubOrigin}); connected ${m.connected}; the same token answers ${m.tokenAfter}; ${m.why ?? ""}`,
    },
    {
      clause: clauses[1],
      ok: moved && shape && kept,
      detail: `the Hub's challenge keys ${JSON.stringify(m.seen?.challengeKeys)} (shapes from ${res.shapes}); with the answer changed the Den stayed on ${f.after}, connected ${f.connected}, token ${f.tokenAfter}, challenges asked ${f.seen?.challenge}; ${f.why ?? ""}`,
    },
    {
      clause: clauses[2],
      ok:
        typeof m.bell === "string" &&
        m.bell.includes("bell.m.hubFollowed") &&
        typeof f.bell === "string" &&
        f.bell.includes("bell.m.hubFollowUnproven"),
      detail: "bell keys after the move and after the refusal",
    },
  ];
}
