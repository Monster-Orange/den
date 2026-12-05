import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import type * as http from "http";
import * as os from "os";
import * as path from "path";
import { serveFile } from "../../../src/ui/server/http-helpers.js";
import {
  checkRequest,
  type GuardContext,
} from "../../../src/sign-in/request-guard.js";
import {
  ROUTES,
  SIGNIN_GETS,
  isMutatingGet,
} from "../../../src/sign-in/route-classes.js";
import {
  CSRF_GET_EXEMPT,
  searchWithoutCsrf,
} from "../../../src/sign-in/page-token.js";
import { frameHeaders } from "../../../src/apps/embed-settings.js";
import { redactSecrets } from "../../../src/secrets/redact.js";
import {
  maskRequestPath,
  readAccessLogConfig,
} from "../../../src/edge/access-log.js";

const PORT = 41234;
const local = `localhost:${PORT}`;
const ctx = (csrf = "the-csrf"): GuardContext => ({
  port: PORT,
  loopbackNames: ["localhost", "127.0.0.1", "[::1]"],
  edgeHosts: () => [],
  verifyBearer: (t) => (t === "den_pt_good" ? "person:someone" : null),
  session: (r) =>
    /den_session_\d+=good/.test(String(r.headers.cookie ?? ""))
      ? { key: "k".repeat(64), csrf }
      : null,
});
const get = (
  url: string,
  headers: Record<string, string> = {},
  method = "GET",
  c = ctx(),
) =>
  checkRequest(
    {
      method,
      url,
      headers: {
        host: local,
        cookie: `den_session_${PORT}=good`,
        "sec-fetch-site": "same-origin",
        ...headers,
      },
    } as unknown as http.IncomingMessage,
    c,
  );
const concrete = (p: string) =>
  p.replace(/:[A-Za-z]+/g, "x1").replace(/\*$/, "x1");
const exempt = (p: string) => Object.hasOwn(CSRF_GET_EXEMPT, p);
const guarded = ROUTES.filter(
  (e) =>
    e.methods.some((m) => m === "GET" || m === "HEAD") &&
    isMutatingGet("GET", concrete(e.path)) &&
    !exempt(e.path),
).map((e) => concrete(e.path));

describe("a cookie GET or HEAD that starts work needs the session's CSRF token", () => {
  it("the list comes from route-classes.ts: every GET that isn't readonly", () => {
    expect(guarded.length).toBeGreaterThanOrEqual(19);
    for (const p of [
      "/api/run",
      "/api/service/exec",
      "/api/workspace/exec",
      "/api/workspace/sync",
      "/api/aws/login",
      "/api/github/branches",
      "/api/github/repos",
      "/api/service/logs",
      "/api/service/taillog",
      "/api/web/sessions",
      "/api/web/waiting",
    ])
      expect(guarded).toContain(p);
  });

  it.each(guarded)("GET %s with no token: 403 csrf", (p) => {
    expect(get(p)).toMatchObject({ ok: false, status: 403, code: "csrf" });
  });

  it.each(guarded)("HEAD %s with no token: 403 csrf", (p) => {
    expect(get(p, {}, "HEAD")).toMatchObject({
      ok: false,
      status: 403,
      code: "csrf",
    });
  });

  it.each(guarded)(
    "GET %s with the token in ?csrf= or the header: passes",
    (p) => {
      expect(get(`${p}?csrf=the-csrf`)).toMatchObject({ ok: true });
      expect(get(p, { "x-den-csrf": "the-csrf" })).toMatchObject({ ok: true });
    },
  );

  it("a wrong, empty or other session's token: refused, never a throw", () => {
    for (const t of ["nope", "", "the-csrf-and-more", "x".repeat(4096)])
      expect(get(`/api/run?csrf=${encodeURIComponent(t)}`)).toMatchObject({
        ok: false,
        code: "csrf",
      });
  });

  it("a rotated session's old token is refused", () => {
    expect(
      get("/api/run?csrf=the-csrf", {}, "GET", ctx("the-new-csrf")),
    ).toMatchObject({ ok: false, code: "csrf" });
    expect(
      get("/api/run?csrf=the-new-csrf", {}, "GET", ctx("the-new-csrf")),
    ).toMatchObject({ ok: true });
  });

  it("a readonly GET still needs no token", () => {
    expect(get("/api/settings")).toMatchObject({ ok: true });
  });
});

describe("sign-in GETs are exempt only through the table", () => {
  it("each exemption gives its reason, and the table is the sign-in GET list", () => {
    expect(Object.keys(CSRF_GET_EXEMPT).sort()).toEqual(
      [...SIGNIN_GETS].sort(),
    );
    for (const [p, why] of Object.entries(CSRF_GET_EXEMPT))
      expect([p, why.length > 20]).toEqual([p, true]);
  });
});

describe("a bearer skips the token only when it authenticates", () => {
  it("the CLI's valid bearer with a cookie: passes, as the CLI", () => {
    const r = get("/api/run", { authorization: "Bearer den_pt_good" });
    expect(r).toMatchObject({ ok: true, principal: { kind: "person" } });
  });

  it("a cookie with a garbage Authorization header and no token: refused", () => {
    for (const a of ["garbage", "Basic Zm9vOmJhcg==", "Bearer", ""])
      expect(get("/api/run", { authorization: a })).toMatchObject({
        ok: false,
        code: "csrf",
      });
  });

  it("a cookie with a bearer that doesn't verify: refused", () => {
    expect(
      get("/api/run", { authorization: "Bearer den_pt_wrong" }),
    ).toMatchObject({ ok: false });
  });

  it("a bearer in the query is no bearer: the cookie still needs its token", () => {
    for (const q of ["token", "access_token", "bearer", "authorization"])
      expect(get(`/api/run?${q}=den_pt_good`)).toMatchObject({
        ok: false,
        code: "csrf",
      });
  });

  it("a cookie GET with its token is the browser's, never the bearer's", () => {
    expect(get("/api/run?csrf=the-csrf")).toMatchObject({
      ok: true,
      principal: { kind: "person-browser" },
    });
  });
});

describe("the token in a URL never reaches a log or Hub", () => {
  const url =
    "/api/run?csrf=AbC_123-xyz0987654321abcdefghijklmnopqr&pillar=smoke";
  it("redactSecrets masks it (stdout, web.log, server.log, audit)", () => {
    const out = redactSecrets(`GET ${url}`);
    expect(out).not.toContain("AbC_123");
    expect(out).toContain("pillar=smoke");
  });
  it("the edge access log masks it by default", () => {
    const out = maskRequestPath(url, readAccessLogConfig({}));
    expect(out).not.toContain("AbC_123");
    expect(out).toContain("pillar=smoke");
  });
});

describe("every event stream is guarded or a named read, and sends no referrer", () => {
  const READ_STREAMS: Record<string, string> = {
    "/api/server-log": "the server's own log lines, already redacted",
    "/api/health/stream": "health checks this install runs anyway",
    "/api/release/deploy": "watches a deploy the person already started",
  };
  const streams = [
    "ui/server/index.ts",
    "projects/workspace-routes.ts",
  ].flatMap((f) => {
    const src = fs.readFileSync(path.join("src", f), "utf8");
    const out: { route: string; block: string }[] = [];
    let at = src.indexOf('"text/event-stream"');
    while (at >= 0) {
      const before = src.slice(0, at);
      const m = [...before.matchAll(/pathname === "(\/api\/[^"]+)"/g)].at(-1);
      out.push({ route: m?.[1] ?? "?", block: src.slice(at, at + 400) });
      at = src.indexOf('"text/event-stream"', at + 1);
    }
    return out;
  });

  it("finds the streams", () => {
    expect(streams.length).toBeGreaterThanOrEqual(10);
  });

  it.each(streams.map((s) => [s.route] as const))("%s", (route) => {
    const guardedRoute = isMutatingGet("GET", route);
    expect([route, guardedRoute || Object.hasOwn(READ_STREAMS, route)]).toEqual(
      [route, true],
    );
  });

  it("every response, streams included, sends no referrer unless a page says otherwise", () => {
    for (const route of [...streams.map((s) => s.route), "/embed"])
      expect(frameHeaders(route, () => [])["Referrer-Policy"]).toBe(
        "no-referrer",
      );
  });

  it("a page sends no Referer to another site, and keeps its Origin on writes", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-csrf-page-"));
    try {
      const f = path.join(dir, "p.html");
      fs.writeFileSync(f, "<html><head><title>x</title></head></html>");
      let got: Record<string, string> = {};
      serveFile(
        {
          getHeader: () => undefined,
          writeHead: (_s: number, h: Record<string, string>) => (got = h),
          end: () => undefined,
        } as unknown as http.ServerResponse,
        f,
      );
      expect(got["Referrer-Policy"]).toBe("same-origin");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("the shell's own unwrapped calls send the token to a guarded GET", () => {
  const src = fs.readFileSync("src/page-frame/ui/shell.js", "utf8");
  const calls = [
    ...src.matchAll(/rawFetch\("(\/api\/[^"?]+)[^"]*",([\s\S]{0,300})/g),
  ];
  it("finds them", () => {
    expect(calls.length).toBeGreaterThanOrEqual(5);
  });
  it.each(calls.map((m) => [m[1], m[2]] as const))("%s", (route, opts) => {
    if (isMutatingGet("GET", route)) expect(opts).toMatch(/X-Den-CSRF/);
  });
});

describe("a refusal page never echoes the token", () => {
  it.each([
    ["?csrf=the-csrf", ""],
    ["?repo=shop&csrf=the-csrf&service=db", "?repo=shop&service=db"],
    ["?repo=shop", "?repo=shop"],
    ["", ""],
  ])("%s → %s", (search, want) => {
    expect(searchWithoutCsrf(search)).toBe(want);
  });
});
