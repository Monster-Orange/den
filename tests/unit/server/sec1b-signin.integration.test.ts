import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { spawnSync, type ChildProcess } from "child_process";
import { createHash } from "crypto";
import * as fs from "fs";
import * as http from "http";
import * as net from "net";
import type { AddressInfo } from "net";
import * as os from "os";
import * as path from "path";
import {
  cliAuthHeaders,
  readWebSecret,
} from "../../../src/sign-in/web-secret.js";
import { mintLoginCode } from "../../../src/sign-in/web-session.js";
import { mintClaimCode } from "../../../src/sign-in/claim-code.js";
import {
  spawnServer,
  startDenServer,
  stopServer,
} from "../../child-servers.js";
import { EDGE_PROOF, writeTestEdgeProof } from "./helpers/edge-proof.js";
import { signedIn, type SignedIn } from "./helpers/signed-in.js";
import { inTerminal, linkIn } from "./helpers/in-terminal.js";

const ENGINE = path.resolve(__dirname, "../../..");
const TSX = path.join(ENGINE, "node_modules", ".bin", "tsx");
const EDGE = "den.acme.localhost";
let tmp = "";
let root = "";
let stateDir = "";
let port = 0;
let server: ChildProcess;
let serverOut = "";
const minted: string[] = [];

interface Reply {
  status: number;
  type: string;
  body: string;
  headers: http.IncomingHttpHeaders;
}
function call(
  method: string,
  p: string,
  headers: Record<string, string> = {},
  body?: string,
  to = port,
): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "localhost",
        port: to,
        path: p,
        method,
        agent: false,
        timeout: 20_000,
        setHost: false,
        headers: {
          host: `localhost:${to}`,
          ...headers,
          ...(body !== undefined
            ? {
                "content-type": "application/json",
                "content-length": String(Buffer.byteLength(body)),
              }
            : {}),
        },
      },
      (res) => {
        let out = "";
        res.on("data", (d: Buffer) => (out += d.toString()));
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            type: String(res.headers["content-type"] ?? ""),
            body: out,
            headers: res.headers,
          }),
        );
      },
    );
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error(`timeout: ${p}`)));
    req.end(body);
  });
}
const json = (r: Reply) => JSON.parse(r.body) as Record<string, unknown>;
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const code = () => {
  const c = mintLoginCode(readWebSecret(stateDir)!);
  minted.push(c);
  return c;
};
const nav = { "sec-fetch-site": "none", accept: "text/html" };
const AWAY = { "x-forwarded-for": "203.0.113.7", ...EDGE_PROOF };
const HERE = { "x-forwarded-for": "127.0.0.1", ...EDGE_PROOF };
const cookieName = () => `den_session_${port}`;
const setCookie = (r: Reply) =>
  ([] as string[])
    .concat(r.headers["set-cookie"] ?? [])
    .find((c) => c.startsWith(`${cookieName()}=`)) ?? "";
const where = (r: Reply) => String(r.headers.location ?? "").split("#")[0];
const flags = (line: string) =>
  line
    .split(";")
    .slice(1)
    .map((f) => f.trim().split("=")[0].toLowerCase())
    .sort();

const anyCookie = (r: Reply) =>
  ([] as string[])
    .concat(r.headers["set-cookie"] ?? [])
    .find((c) => /^(__Host-)?den_session_\d+=[^;]/.test(c)) ?? "";
function pairOf(r: Reply): { id: string; code: string } | undefined {
  const m =
    /<script type="application\/json" id="den-error">\s*([\s\S]*?)\s*<\/script>/.exec(
      r.body,
    );
  return m
    ? (JSON.parse(m[1]) as { signin?: { pair?: { id: string; code: string } } })
        .signin?.pair
    : undefined;
}
let person: SignedIn | null = null;
async function approve(code: string): Promise<void> {
  const send = () =>
    call(
      "POST",
      "/api/web/approve",
      {
        ...person!.headers,
        "sec-fetch-site": "same-origin",
        "x-den-approve-key": person!.approveKey,
      },
      JSON.stringify({ code }),
    );
  let r = person ? await send() : null;
  if (r?.status !== 200) {
    person = await signedIn(stateDir, `http://localhost:${port}`);
    minted.push(person.value, person.approveKey);
    r = await send();
  }
  expect(r.status).toBe(200);
}
async function signInReply(
  extra: Record<string, string> = {},
  next?: string,
): Promise<Reply> {
  const r = await call(
    "GET",
    `/auth?c=${encodeURIComponent(code())}${next ? `&next=${encodeURIComponent(next)}` : ""}`,
    { ...nav, ...extra },
  );
  if (r.status === 303) return r;
  const pair = pairOf(r);
  if (!pair) throw new Error(`the link showed no pairing screen (${r.status})`);
  await approve(pair.code);
  const { accept: _a, ...rest } = { ...nav, ...extra };
  void _a;
  return call("GET", `/api/signin/code/${encodeURIComponent(pair.id)}`, {
    ...rest,
    "sec-fetch-site": "same-origin",
  });
}
async function signIn(
  extra: Record<string, string> = {},
): Promise<Record<string, string>> {
  const r = await signInReply(extra);
  const pair = anyCookie(r).split(";")[0];
  expect(pair.length).toBeGreaterThan(0);
  minted.push(pair.split("=")[1] ?? "");
  return { cookie: pair };
}
async function sessionCsrf(c: Record<string, string>, host?: string) {
  const r = await call("GET", "/api/session", {
    "sec-fetch-site": "same-origin",
    ...c,
    ...(host ? { host } : {}),
  });
  return json(r);
}
const view = (o: Record<string, unknown>) => ({
  csrf: typeof o.csrf === "string" ? "<token>" : o.csrf,
  actor: o.actor,
  signedIn: o.signedIn,
});
const bearer = () => ({
  authorization: cliAuthHeaders(stateDir).Authorization ?? "",
});

function write(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}
async function freePort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "localhost", r));
  const p = (s.address() as AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}
function serverEnv(dist: string, home: string, p: number) {
  writeTestEdgeProof(path.join(tmp, "edge-state"));
  return {
    ...process.env,
    DEN_ROOT: dist,
    DEN_ENGINE_ROOT: ENGINE,
    DEN_EDGE_DIR: path.join(tmp, "edge-state"),
    DEN_HOME: path.join(home, ".den"),
    HOME: home,
    DEN_NO_OPEN: "1",
    NO_COLOR: "1",
    PORT: String(p),
  };
}
function cli(args: string[]) {
  return spawnSync(
    TSX,
    [path.join(ENGINE, "src", "ui", "cli", "index.ts"), ...args],
    {
      cwd: root,
      encoding: "utf-8",
      timeout: 60_000,
      env: {
        ...serverEnv(root, path.join(tmp, "home"), port),
        CI: "1",
      },
    },
  );
}

beforeAll(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-sec1b-")));
  root = path.join(tmp, "dist");
  stateDir = path.join(tmp, "home", ".den");
  write(path.join(root, "den.yml"), "product:\n  name: den\n");
  write(
    path.join(root, "config", "den.yml"),
    [
      "environments: [local]",
      "edge:",
      "  org: acme",
      "  domain: acme.localhost",
      "  tls: none",
      "",
    ].join("\n"),
  );
  const started = await startDenServer(
    TSX,
    [path.join(ENGINE, "src", "ui", "server", "index.ts")],
    {
      cwd: root,
      env: serverEnv(root, path.join(tmp, "home"), 0),
    },
    { timeoutMs: 40_000 },
  );
  server = started.server;
  port = started.port;
}, 60_000);

afterAll(async () => {
  await stopServer(server);
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("the login link", () => {
  it("first run: a valid code: a session cookie (HttpOnly, SameSite=Lax, Path=/, no Secure on http) and a 303 to next", async () => {
    const r = await call(
      "GET",
      `/auth?c=${encodeURIComponent(code())}&next=${encodeURIComponent("/settings?x=1")}`,
      nav,
    );
    expect(r.status).toBe(303);
    expect(where(r)).toBe("/settings?x=1");
    expect(String(r.headers.location)).toMatch(/#ak=[A-Za-z0-9_-]{43}$/);
    const line = setCookie(r);
    expect(line.length).toBeGreaterThan(0);
    expect(flags(line)).toEqual(["httponly", "max-age", "path", "samesite"]);
    expect(line).toMatch(/; Path=\//);
    expect(line).toMatch(/; SameSite=Lax/);
    expect(line).toMatch(/; Max-Age=34560000/);
    expect(r.headers["cache-control"]).toBe("no-store");
  });

  it("once set up, it opens the pairing screen (no cookie), and the approved device's poll sets one (issue 819)", async () => {
    const c = code();
    const first = await call("GET", `/auth?c=${encodeURIComponent(c)}`, nav);
    const pair = pairOf(first);
    expect([first.status, setCookie(first), !!pair]).toEqual([401, "", true]);
    expect(first.body.includes(c)).toBe(false);
    await approve(pair!.code);
    const done = await call(
      "GET",
      `/api/signin/code/${encodeURIComponent(pair!.id)}`,
      { "sec-fetch-site": "same-origin" },
    );
    const line = setCookie(done);
    minted.push(line.split(";")[0].split("=")[1] ?? "");
    expect(flags(line)).toEqual(["httponly", "max-age", "path", "samesite"]);
  });

  it("is one-time: the second use gets the signed-out page, which never echoes the code", async () => {
    const c = code();
    const first = await call("GET", `/auth?c=${encodeURIComponent(c)}`, nav);
    expect([first.status, setCookie(first)]).toEqual([401, ""]);
    const again = await call("GET", `/auth?c=${encodeURIComponent(c)}`, nav);
    expect(again.status).toBe(401);
    expect(setCookie(again)).toBe("");
    expect(again.type).toMatch(/text\/html/);
    expect(again.body).toContain('"code":"signin_required"');
    expect(again.body).toContain('"expired":true');
    expect(again.body).toContain(
      "That sign-in link expired or was used. Run `den web login` for a new one.",
    );
    expect(again.body.includes(c)).toBe(false);
    expect(again.body.includes(encodeURIComponent(c))).toBe(false);
  });

  it("a tampered or junk code is refused the same way", async () => {
    const c = code();
    const bad = c.slice(0, -2) + (c.endsWith("AA") ? "BB" : "AA");
    for (const q of [bad, "nope", ""]) {
      const r = await call("GET", `/auth?c=${encodeURIComponent(q)}`, nav);
      expect([r.status, setCookie(r)]).toEqual([401, ""]);
    }
  });

  it.each([
    "//evil.example",
    "http://evil.example",
    "/\\evil.example",
    "https:evil.example",
  ])("next=%p goes to /", async (n) => {
    const c = await signIn();
    const r = await call(
      "GET",
      `/auth?c=${encodeURIComponent(code())}&next=${encodeURIComponent(n)}`,
      { ...nav, ...c },
    );
    expect([r.status, where(r)]).toEqual([303, "/"]);
  });

  it("another site can't sign a browser in (a cross-site /auth is a mutating GET)", async () => {
    const r = await call("GET", `/auth?c=${encodeURIComponent(code())}`, {
      "sec-fetch-site": "cross-site",
    });
    expect([r.status, setCookie(r)]).toEqual([403, ""]);
  });

  it("Secure only over HTTPS from the edge: X-Forwarded-Proto counts on the edge Host, with the edge's proof, only", async () => {
    const edge = await signInReply({
      host: EDGE,
      "x-forwarded-proto": "https",
      ...EDGE_PROOF,
    });
    expect(edge.status).toBe(200);
    const line =
      ([] as string[])
        .concat(edge.headers["set-cookie"] ?? [])
        .find((c) => c.startsWith(`__Host-${cookieName()}=`)) ?? "";
    expect(flags(line)).toContain("secure");
    const spoof = await signInReply({ "x-forwarded-proto": "https" });
    expect(spoof.status).toBe(200);
    expect(setCookie(spoof).length).toBeGreaterThan(0);
    expect(flags(setCookie(spoof))).not.toContain("secure");
    const unproved = await signInReply({
      host: EDGE,
      "x-forwarded-proto": "https",
    });
    expect(unproved.status).toBe(200);
    expect(setCookie(unproved).length).toBeGreaterThan(0);
    expect(flags(setCookie(unproved))).not.toContain("secure");
  });
});

describe("the setup link (0.4.12: /auth?claim=)", () => {
  const claim = () => {
    const c = mintClaimCode(readWebSecret(stateDir)!);
    minted.push(c);
    return c;
  };

  it("once set up: spent as it opens the pairing screen, which says so; no cookie, no referrer", async () => {
    const c = claim();
    const r = await call("GET", `/auth?claim=${encodeURIComponent(c)}`, nav);
    expect([r.status, setCookie(r), !!pairOf(r)]).toEqual([401, "", true]);
    expect(r.body).toContain('"pairLead":"err.signin.claimSetUp"');
    expect(r.body).toContain("Settings › Access");
    expect(r.body.includes(c)).toBe(false);
    expect(r.headers["referrer-policy"]).toBe("no-referrer");
    expect(r.headers["cache-control"]).toBe("no-store");
    const again = await call(
      "GET",
      `/auth?claim=${encodeURIComponent(c)}`,
      nav,
    );
    expect([again.status, setCookie(again), !!pairOf(again)]).toEqual([
      401,
      "",
      false,
    ]);
    expect(again.body).toContain("This setup link was used or has expired.");
    expect(again.body).toContain("someone else may have");
    expect(again.body.includes(c)).toBe(false);
    expect(again.body.includes(encodeURIComponent(c))).toBe(false);
  });

  it("a changed code, a login code, or junk: no cookie", async () => {
    const c = claim();
    const bad = c.slice(0, -2) + (c.endsWith("AA") ? "BB" : "AA");
    for (const q of [bad, code(), "nope", ""]) {
      const r = await call("GET", `/auth?claim=${encodeURIComponent(q)}`, nav);
      expect([r.status, setCookie(r)]).toEqual([401, ""]);
    }
  });

  it("an agent's token can't use one, and another site can't open one", async () => {
    const r = await call("GET", `/auth?claim=${encodeURIComponent(claim())}`, {
      ...nav,
      authorization: "Bearer den_at_not_a_real_token",
    });
    expect(setCookie(r)).toBe("");
    const x = await call("GET", `/auth?claim=${encodeURIComponent(claim())}`, {
      "sec-fetch-site": "cross-site",
    });
    expect([x.status, setCookie(x)]).toEqual([403, ""]);
  });

  it("end to end: the cookie and the CSRF token /api/session hands out are not enough to let a browser in; the approval key is", async () => {
    const me = await signedIn(stateDir, `http://localhost:${port}`);
    const key = me.approveKey;
    minted.push(key, me.value);
    const cookie = { cookie: me.cookie };
    const sess = await sessionCsrf(cookie);
    expect(JSON.stringify(sess).includes(key)).toBe(false);
    const page = {
      ...cookie,
      origin: `http://localhost:${port}`,
      "x-den-csrf": String(sess.csrf),
    };
    const body = JSON.stringify({ host: "nope.example" });
    const without = await call("POST", "/api/web/pair", page, body);
    expect([without.status, json(without).code]).toEqual([
      403,
      "signin_to_approve",
    ]);
    const anon = json(await call("GET", "/api/session"));
    expect(anon.csrf).toBeNull();
    const a = await call(
      "POST",
      "/api/web/pair",
      { origin: `http://localhost:${port}`, "x-den-csrf": "" },
      body,
    );
    expect([a.status, json(a).code]).toEqual([401, "signin_required"]);
    const withKey = await call(
      "POST",
      "/api/web/pair",
      { ...page, "x-den-approve-key": key },
      body,
    );
    expect(withKey.status).toBe(400);
    expect(json(withKey).code).toBe("unknown_host");
    const cli = await call("POST", "/api/web/pair", bearer(), body);
    expect(json(cli).code).toBe("unknown_host");
  });
});

describe("/api/session", () => {
  it("signed in: the session's own CSRF token and actor person-browser; signed out on loopback: no token, and why (a write needs a sign-in on this machine too, 0.4.71)", async () => {
    const anon = await sessionCsrf({});
    expect(view(anon)).toEqual({
      csrf: null,
      actor: null,
      signedIn: false,
    });
    expect(typeof anon.reason).toBe("string");
    const c = await signIn();
    const mine = await sessionCsrf(c);
    expect(view(mine)).toEqual({
      csrf: "<token>",
      actor: "person-browser",
      signedIn: true,
    });
    const other = await sessionCsrf(await signIn());
    expect(hash(String(mine.csrf))).not.toBe(hash(String(other.csrf)));
  });

  it("beyond loopback without a session: no CSRF token at all", async () => {
    const r = await sessionCsrf(AWAY, EDGE);
    expect(view(r)).toEqual({ csrf: null, actor: null, signedIn: false });
  });

  it("the edge from this machine (X-Forwarded-For loopback's): no token without a session, as on loopback", async () => {
    expect(view(await sessionCsrf(HERE, EDGE))).toEqual({
      csrf: null,
      actor: null,
      signedIn: false,
    });
  });

  it("SEC-2a: a client the edge can't place (no X-Forwarded-For) has no CSRF token until it signs in", async () => {
    expect(view(await sessionCsrf({}, EDGE))).toEqual({
      csrf: null,
      actor: null,
      signedIn: false,
    });
  });
});

describe("the route classes", () => {
  const start = "/api/workspaces/north/agents";
  const startBody = JSON.stringify({ persona: "planner" });

  it("loopback read-only is open without a session", async () => {
    for (const p of ["/api/settings", "/api/health", "/api/session"])
      expect([p, (await call("GET", p)).status]).toEqual([p, 200]);
    expect(
      (await call("GET", "/settings", { accept: "text/html" })).status,
    ).toBe(200);
  });

  it("shell-grade needs a sign-in on this machine too (0.4.71): with no session or bearer an agent start is 401 signin_required", async () => {
    const r = await call(
      "POST",
      start,
      { origin: `http://localhost:${port}`, "x-den-csrf": "" },
      startBody,
    );
    expect([r.status, json(r).code]).toEqual([401, "signin_required"]);
    const list = await call("GET", "/api/web/sessions", {
      "sec-fetch-site": "same-origin",
    });
    expect([list.status, json(list).code]).toEqual([401, "signin_required"]);
    const c = await signIn();
    const signed = await call("GET", "/api/web/sessions", {
      "sec-fetch-site": "same-origin",
      ...c,
      "x-den-csrf": String((await sessionCsrf(c)).csrf),
    });
    expect(signed.status).toBe(200);
  });

  it("shell-grade with a session, Origin and its CSRF reaches the route", async () => {
    const c = await signIn();
    const csrf = String((await sessionCsrf(c)).csrf);
    const r = await call(
      "POST",
      start,
      { origin: `http://localhost:${port}`, "x-den-csrf": csrf, ...c },
      startBody,
    );
    expect([401, 403].includes(r.status)).toBe(false);
    const start0 = await call(
      "POST",
      start,
      {
        origin: `http://localhost:${port}`,
        "x-den-csrf": String((await sessionCsrf(await signIn())).csrf),
        ...c,
      },
      startBody,
    );
    expect(json(start0).code).toBe("csrf");
  });

  it("the person's bearer passes shell-grade", async () => {
    const r = await call("POST", start, bearer(), startBody);
    expect([401, 403].includes(r.status)).toBe(false);
  });

  it("an edge Host for another machine with no session gets 401 even on read-only; with a session issued there it passes", async () => {
    for (const p of ["/api/settings", "/api/health", "/api/server-info"]) {
      const r = await call("GET", p, { host: EDGE, ...AWAY });
      expect([p, r.status, json(r).code]).toEqual([p, 401, "signin_required"]);
    }
    const page = await call("GET", "/", {
      host: EDGE,
      ...AWAY,
      accept: "text/html",
    });
    expect(page.status).toBe(401);
    expect(page.body).toContain('"code":"signin_required"');
    expect(page.body).toContain('data-api-off="1"');
    expect(page.body).toContain(`den web login --origin http://${EDGE}`);
    expect(page.body).not.toMatch(/<input[^>]*type="password"/);
    expect(
      (await call("GET", "/page-frame/ui/shell.js", { host: EDGE, ...AWAY }))
        .status,
    ).toBe(200);
    const c = await signIn({ host: EDGE, ...AWAY });
    expect(
      (await call("GET", "/api/settings", { host: EDGE, ...AWAY, ...c }))
        .status,
    ).toBe(200);
    expect(
      (
        await call("GET", "/", {
          host: EDGE,
          ...AWAY,
          accept: "text/html",
          ...c,
        })
      ).status,
    ).toBe(200);
  });

  it("the edge from this machine (0.4.3; the edge attests it): reads need no sign-in; a write needs one, as on loopback (0.4.71); Origin and CSRF still apply", async () => {
    for (const p of ["/api/settings", "/api/server-info"]) {
      const r = await call("GET", p, { host: EDGE, ...HERE });
      expect([p, r.status]).toEqual([p, 200]);
    }
    const page = await call("GET", "/", {
      host: EDGE,
      accept: "text/html",
      ...HERE,
    });
    expect(page.status).toBe(200);
    const unsigned = await call(
      "POST",
      start,
      { host: EDGE, origin: `http://${EDGE}`, ...HERE },
      startBody,
    );
    expect([unsigned.status, json(unsigned).code]).toEqual([
      401,
      "signin_required",
    ]);
    const c = await signIn({ host: EDGE, ...HERE });
    const tok = String((await sessionCsrf({ ...HERE, ...c }, EDGE)).csrf);
    const ok = await call(
      "POST",
      start,
      {
        host: EDGE,
        origin: `http://${EDGE}`,
        "x-den-csrf": tok,
        ...HERE,
        ...c,
      },
      startBody,
    );
    expect([401, 403].includes(ok.status)).toBe(false);
    const noCsrf = await call(
      "POST",
      start,
      { host: EDGE, origin: `http://${EDGE}`, ...HERE, ...c },
      startBody,
    );
    expect([noCsrf.status, json(noCsrf).code]).toEqual([403, "csrf"]);
  });

  it("/signin is read-only (§6b.3): signed in it goes straight on to next; signed out it renders the signed-out page itself, on this machine too (0.4.71)", async () => {
    const c0 = await signIn();
    for (const headers of [
      { ...nav },
      { ...nav, "sec-fetch-site": "cross-site" },
      { ...nav, host: `127.0.0.1:${port}` },
    ]) {
      const out = await call("GET", "/signin?next=%2Fsettings", headers);
      expect([headers.host ?? "localhost", out.status]).toEqual([
        headers.host ?? "localhost",
        401,
      ]);
      expect(out.body).toContain('"code":"signin_required"');
      expect(out.body).toContain("web login");
      const r = await call("GET", "/signin?next=%2Fsettings", {
        ...headers,
        ...c0,
      });
      expect([
        headers.host ?? "localhost",
        r.status,
        r.headers.location,
      ]).toEqual([headers.host ?? "localhost", 303, "/settings"]);
    }
    const edge = await call("GET", "/signin?next=%2Fsettings", {
      ...nav,
      host: EDGE,
      ...AWAY,
    });
    expect(edge.status).toBe(401);
    expect(edge.body).toContain('"code":"signin_required"');
    expect(edge.body).toContain('"scope":"den"');
    expect(edge.body).toContain("web login");
    expect(edge.body).toContain('"github":{"state":"no_owner"');
    expect(edge.body).not.toMatch(/<input[^>]*type="password"/);
    expect(edge.body).not.toMatch(/<form/i);
    const c = await signIn();
    const evil = await call("GET", "/signin?next=%2F%2Fevil.example", {
      ...nav,
      ...c,
    });
    expect([evil.status, where(evil)]).toEqual([303, "/"]);
  });

  it("signing out ends the session and clears the cookie", async () => {
    const c = await signIn();
    const csrf = String((await sessionCsrf(c)).csrf);
    const r = await call(
      "POST",
      "/api/session/logout",
      { origin: `http://localhost:${port}`, "x-den-csrf": csrf, ...c },
      "{}",
    );
    expect(r.status).toBe(200);
    expect(setCookie(r)).toMatch(/Max-Age=0/);
    expect(view(await sessionCsrf(c)).signedIn).toBe(false);
  });
});

describe("the CLI: web login, web sessions, web logout", () => {
  it("`web login --no-wait` prints one link on stdout (the origin asked for, /auth, a code); once set up it opens the pairing screen, once (issue 819)", async () => {
    const r = await inTerminal(
      TSX,
      [
        path.join(ENGINE, "src", "ui", "cli", "index.ts"),
        "web",
        "login",
        "--no-wait",
        "--port",
        String(port),
        "--origin",
        `http://localhost:${port}`,
        "--next",
        "/settings",
      ],
      {
        cwd: root,
        env: { ...serverEnv(root, path.join(tmp, "home"), port), CI: "1" },
      },
    ).done;
    expect(r.status).toBe(0);
    const link = linkIn(r.text);
    minted.push(link);
    const u = new URL(link);
    expect([u.origin, u.pathname, u.searchParams.get("next")]).toEqual([
      `http://localhost:${port}`,
      "/auth",
      "/settings",
    ]);
    expect(r.text).toMatch(/within 5 minutes/);
    expect(r.text.split(u.searchParams.get("c") ?? "\0").length).toBe(2);
    const piped = cli([
      "web",
      "login",
      "--no-wait",
      "--port",
      String(port),
      "--origin",
      `http://localhost:${port}`,
    ]);
    expect([piped.status, piped.stdout]).toEqual([1, ""]);
    const a = await call("GET", `${u.pathname}${u.search}`, nav);
    expect([a.status, setCookie(a), !!pairOf(a)]).toEqual([401, "", true]);
    const b = await call("GET", `${u.pathname}${u.search}`, nav);
    expect([b.status, setCookie(b), !!pairOf(b)]).toEqual([401, "", false]);
  }, 90_000);

  it("`web sessions` lists browsers (id prefix, created, last seen, host, user agent); `web logout <id>` ends one", async () => {
    await signIn({ "user-agent": "DemoBrowser/1.0 (sec1b)" });
    const list = cli(["web", "sessions", "--port", String(port), "--json"]);
    expect(list.status).toBe(0);
    const rows = JSON.parse(list.stdout) as Array<Record<string, string>>;
    const mine = rows.find((x) => x.userAgent === "DemoBrowser/1.0 (sec1b)");
    expect(mine).toMatchObject({ host: `localhost:${port}` });
    expect(mine!.id).toMatch(/^[0-9a-f]{8}$/);
    expect(Date.parse(mine!.createdAt)).toBeGreaterThan(0);
    expect(Date.parse(mine!.lastSeenAt)).toBeGreaterThan(0);
    const table = cli(["web", "sessions", "--port", String(port)]);
    expect(table.stdout).toMatch(
      /^ID\s+CREATED\s+LAST SEEN\s+HOST\s+USER AGENT/,
    );
    const out = cli(["web", "logout", mine!.id, "--port", String(port)]);
    expect([out.status, out.stdout.trim()]).toEqual([
      0,
      "Signed out 1 browser.",
    ]);
    const after = JSON.parse(
      cli(["web", "sessions", "--port", String(port), "--json"]).stdout,
    ) as Array<Record<string, string>>;
    expect(after.some((x) => x.id === mine!.id)).toBe(false);
  }, 120_000);

  it("`web logout --all` rotates web.secret: old cookies and the old person token get 401; the CLI keeps working", async () => {
    const c = await signIn();
    const edgeCookie = await signIn({ host: EDGE });
    const oldToken = bearer();
    const oldSecret = hash(readWebSecret(stateDir)!.toString("hex"));
    expect(
      (await call("GET", "/api/settings", { host: EDGE, ...edgeCookie }))
        .status,
    ).toBe(200);

    const r = cli(["web", "logout", "--all", "--port", String(port)]);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/web\.secret rotated/);
    expect(r.stdout).toMatch(
      /Revoked 0 agent tokens: a running agent must be restarted or resumed/,
    );
    expect(hash(readWebSecret(stateDir)!.toString("hex"))).not.toBe(oldSecret);
    expect(fs.statSync(path.join(stateDir, "web.secret")).mode & 0o777).toBe(
      0o600,
    );

    expect(view(await sessionCsrf(c)).signedIn).toBe(false);
    const edge = await call("GET", "/api/settings", {
      host: EDGE,
      ...AWAY,
      ...edgeCookie,
    });
    expect([edge.status, json(edge).code]).toEqual([401, "signin_required"]);
    const stale = await call("GET", "/api/web/sessions", oldToken);
    expect([stale.status, json(stale).code]).toEqual([401, "unauthorized"]);
    const list = cli(["web", "sessions", "--port", String(port), "--json"]);
    expect(list.status).toBe(0);
    expect(JSON.parse(list.stdout)).toEqual([]);
    expect((await call("GET", "/api/web/sessions", bearer())).status).toBe(200);
  }, 120_000);
});

describe("nothing leaks", () => {
  it("no login code or cookie value is in the server's output (its log)", () => {
    expect(minted.length).toBeGreaterThan(5);
    for (const m of minted.filter(Boolean)) {
      expect(serverOut.includes(m)).toBe(false);
      expect(serverOut.includes(encodeURIComponent(m))).toBe(false);
    }
  });
});

describe("a plain-http LAN bind (DEN_BIND_HOST=0.0.0.0, web.allow_plain_http_remote)", () => {
  const name = os.hostname().toLowerCase();
  let lanDist = "";
  let lanHome = "";
  let lanPort = 0;
  let lan: ChildProcess | null = null;

  beforeAll(async () => {
    if (!name) return;
    lanDist = path.join(tmp, "lan");
    lanHome = path.join(tmp, "lan-home");
    write(path.join(lanDist, "den.yml"), "product:\n  name: den\n");
    write(path.join(lanDist, "config", "den.yml"), "environments: [local]\n");
    write(
      path.join(lanDist, "config", "local", "user.yml"),
      "web:\n  allow_plain_http_remote: true\n",
    );
    lanPort = await freePort();
    lan = spawnServer(
      TSX,
      [path.join(ENGINE, "src", "ui", "server", "index.ts")],
      {
        cwd: lanDist,
        env: {
          ...serverEnv(lanDist, lanHome, lanPort),
          DEN_BIND_HOST: "0.0.0.0",
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    lan.stdout!.on("data", (d: Buffer) => (serverOut += d.toString()));
    lan.stderr!.on("data", (d: Buffer) => (serverOut += d.toString()));
    const deadline = Date.now() + 40_000;
    for (;;) {
      try {
        const r = await call("GET", "/api/server-info", {}, undefined, lanPort);
        if (r.status === 200) break;
      } catch {
        /* empty */
      }
      if (Date.now() > deadline) throw new Error("LAN server did not start");
      await new Promise((r) => setTimeout(r, 200));
    }
  }, 60_000);
  afterAll(async () => {
    if (lan) await stopServer(lan);
  });

  it("first run: a `web login --origin http://<this machine>:<port>` link with no fetch-metadata headers asks for the code it printed; that code signs in", async () => {
    if (!name) return;
    const t = inTerminal(
      TSX,
      [
        path.join(ENGINE, "src", "ui", "cli", "index.ts"),
        "web",
        "login",
        "--port",
        String(lanPort),
        "--origin",
        `http://${name}:${lanPort}`,
      ],
      {
        cwd: lanDist,
        env: { ...serverEnv(lanDist, lanHome, lanPort), CI: "1" },
      },
    );
    let printed = "";
    const link = await new Promise<string>((resolve) =>
      t.onText((all) => {
        if (/waiting for the link/.test(all)) {
          printed =
            /it asks for this code: ([0-9A-Z]{4}-[0-9A-Z]{4})/.exec(all)?.[1] ??
            "";
          resolve(linkIn(all));
        }
      }),
    );
    minted.push(printed);
    expect(printed).not.toBe("");
    minted.push(link);
    const u = new URL(link);
    minted.push(u.searchParams.get("c") ?? "");
    expect([u.host, u.pathname]).toEqual([`${name}:${lanPort}`, "/auth"]);
    {
      const host = { host: u.host, accept: "text/html" };
      const cross = await call(
        "GET",
        `${u.pathname}${u.search}`,
        { ...host, "sec-fetch-site": "cross-site" },
        undefined,
        lanPort,
      );
      expect([cross.status, setCookie(cross)]).toEqual([403, ""]);
      const opened = await call(
        "GET",
        `${u.pathname}${u.search}`,
        host,
        undefined,
        lanPort,
      );
      expect(opened.headers["set-cookie"] ?? []).toEqual([]);
      const a = await call(
        "POST",
        `${u.pathname}${u.search}`,
        { host: u.host, origin: `http://${u.host}` },
        JSON.stringify({ code: printed }),
        lanPort,
      );
      const line = ([] as string[])
        .concat(a.headers["set-cookie"] ?? [])
        .find((c) => c.startsWith(`den_session_${lanPort}=`));
      minted.push(line?.split(";")[0].split("=")[1] ?? "");
      expect([a.status, JSON.parse(a.body).next, !!line]).toEqual([
        200,
        "/",
        true,
      ]);
    }
    const r = await t.done;
    expect(r.status).toBe(0);
    expect(r.text).toMatch(/Signed in: /);
  }, 90_000);
});

describe("a plain-http bind to one LAN address (DEN_BIND_HOST=<LAN IPv4>)", () => {
  const lanV4 = Object.values(os.networkInterfaces())
    .flatMap((l) => l ?? [])
    .find((a) => a.family === "IPv4" && !a.internal)?.address;
  let v4Dist = "";
  let v4Home = "";
  let v4Port = 0;
  let v4: ChildProcess | null = null;

  function status(p: string): Promise<number | null> {
    return new Promise((resolve) => {
      const req = http.get(
        {
          host: lanV4,
          port: v4Port,
          path: p,
          agent: false,
          timeout: 1_500,
          headers: { connection: "close" },
        },
        (res) => {
          res.resume();
          res.on("end", () => resolve(res.statusCode ?? null));
        },
      );
      req.on("timeout", () => req.destroy());
      req.on("error", () => resolve(null));
    });
  }

  beforeAll(async () => {
    if (!lanV4) return;
    v4Dist = path.join(tmp, "lan-v4");
    v4Home = path.join(tmp, "lan-v4-home");
    write(path.join(v4Dist, "den.yml"), "product:\n  name: den\n");
    write(path.join(v4Dist, "config", "den.yml"), "environments: [local]\n");
    v4Port = await freePort();
    write(
      path.join(v4Dist, "config", "local", "user.yml"),
      `web:\n  allow_plain_http_remote: true\n  url: http://${lanV4}:${v4Port}\n`,
    );
    v4 = spawnServer(
      TSX,
      [path.join(ENGINE, "src", "ui", "server", "index.ts")],
      {
        cwd: v4Dist,
        env: { ...serverEnv(v4Dist, v4Home, v4Port), DEN_BIND_HOST: lanV4 },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    v4.stdout!.on("data", (d: Buffer) => (serverOut += d.toString()));
    v4.stderr!.on("data", (d: Buffer) => (serverOut += d.toString()));
    const deadline = Date.now() + 40_000;
    while ((await status("/api/server-info")) === null) {
      if (Date.now() > deadline) throw new Error("LAN v4 server did not start");
      await new Promise((r) => setTimeout(r, 200));
    }
  }, 60_000);
  afterAll(async () => {
    if (v4) await stopServer(v4);
  });

  it("an unsigned probe is refused there, and `web up` still calls the server running", async () => {
    if (!lanV4) return;
    expect(await status("/api/server-info")).toBe(401);
    const r = spawnSync(
      TSX,
      [
        path.join(ENGINE, "src", "ui", "cli", "index.ts"),
        "web",
        "up",
        "--no-open",
        "--port",
        String(v4Port),
      ],
      {
        cwd: v4Dist,
        encoding: "utf-8",
        timeout: 60_000,
        env: {
          ...serverEnv(v4Dist, v4Home, v4Port),
          DEN_BIND_HOST: lanV4,
          CI: "1",
        },
      },
    );
    expect(r.stdout).toContain(`already running at http://${lanV4}:${v4Port}`);
    expect(r.status).toBe(0);
  }, 90_000);
});

describe("refusing to start", () => {
  async function start(
    name: string,
    opts: {
      env?: Record<string, string>;
      userYml?: string;
      untilListening?: boolean;
    },
  ): Promise<{ code: number | null | "listening"; out: string }> {
    const dist = path.join(tmp, name);
    write(path.join(dist, "den.yml"), "product:\n  name: den\n");
    write(path.join(dist, "config", "den.yml"), "environments: [local]\n");
    if (opts.userYml)
      write(path.join(dist, "config", "local", "user.yml"), opts.userYml);
    const p = await freePort();
    const child = spawnServer(
      TSX,
      [path.join(ENGINE, "src", "ui", "server", "index.ts")],
      {
        cwd: dist,
        env: {
          ...serverEnv(dist, path.join(tmp, `${name}-home`), p),
          ...opts.env,
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let out = "";
    child.stdout!.on("data", (d: Buffer) => (out += d.toString()));
    child.stderr!.on("data", (d: Buffer) => (out += d.toString()));
    const code = await new Promise<number | null | "listening">((resolve) => {
      const t = setTimeout(() => {
        void stopServer(child);
        resolve(null);
      }, 45_000);
      child.once("exit", (c) => {
        clearTimeout(t);
        resolve(c);
      });
      if (opts.untilListening) {
        const poll = async (): Promise<void> => {
          if (child.exitCode !== null) return;
          try {
            if (
              (await call("GET", "/api/server-info", {}, undefined, p))
                .status === 200
            ) {
              clearTimeout(t);
              resolve("listening");
              return;
            }
          } catch {
            /* empty */
          }
          setTimeout(() => void poll(), 200);
        };
        void poll();
      }
    });
    await stopServer(child);
    return { code, out };
  }

  it("a non-loopback bind without HTTPS in front exits 1, saying why", async () => {
    const r = await start("bind", { env: { DEN_BIND_HOST: "0.0.0.0" } });
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/Refusing to listen on 0\.0\.0\.0/);
    expect(r.out).toMatch(/clear text/);
    expect(r.out).toMatch(/web\.allow_plain_http_remote: true/);
  }, 60_000);

  it("an old web.session value (even a wrong one) never stops the start: it is ignored, with a warning", async () => {
    const r = await start("cfg", {
      userYml: "web:\n  session:\n    idle: forever\n",
      untilListening: true,
    });
    expect(r.code).toBe("listening");
    expect(r.out).toMatch(
      /web\.session\.idle \(config\/local\/user\.yml\): ignored\. A browser session never expires/,
    );
  }, 60_000);
});
