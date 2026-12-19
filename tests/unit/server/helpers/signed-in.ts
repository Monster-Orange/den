import { createHmac, randomBytes } from "crypto";
import * as fs from "fs";
import * as http from "http";
import * as path from "path";
import {
  approveKeyHash,
  checkLoginCode,
  mintLoginCode,
  WEB_SESSIONS_FILE,
} from "../../../../src/sign-in/web-session.js";
import { readWebSecret } from "../../../../src/sign-in/web-secret.js";
import { FIRST_RUN_FILE } from "../../../../src/sign-in/first-run.js";
import { denAuth } from "./den-auth.js";
import { asPerson } from "./as-person.js";
import { openLoaded, type Watchable } from "./page-load.js";

export interface SignedIn {
  cookie: string;
  value: string;
  name: string;
  csrf: string;
  approveKey: string;
  headers: Record<string, string>;
}

interface Reply {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

function call(
  base: string,
  method: string,
  p: string,
  headers: Record<string, string>,
  body?: string,
): Promise<Reply> {
  const u = new URL(p, base);
  return new Promise((resolve, reject) => {
    const r = http.request(
      {
        host: u.hostname,
        port: u.port,
        path: u.pathname + u.search,
        method,
        agent: false,
        timeout: 15_000,
        headers: {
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
            headers: res.headers,
            body: out,
          }),
        );
      },
    );
    r.on("error", reject);
    r.on("timeout", () =>
      r.destroy(new Error(`timeout: ${method} ${u.pathname}`)),
    );
    r.end(body);
  });
}

const parse = (r: Reply): Record<string, unknown> => {
  try {
    return JSON.parse(r.body) as Record<string, unknown>;
  } catch {
    return {};
  }
};

export interface NamedHost {
  host: string;
  edge: Record<string, string>;
}

interface Where {
  stateDir: string;
  server: string;
  origin: string;
  via: Record<string, string>;
  named?: NamedHost;
}

interface Minted {
  pair: string;
  approveKey: string;
}

function cookieSet(r: Reply): string | null {
  return (
    ([] as string[])
      .concat(r.headers["set-cookie"] ?? [])
      .map((c) => c.split(";")[0])
      .find((c) => /^(__Host-)?den_session_\d+=./.test(c)) ?? null
  );
}

async function firstRun(w: Where): Promise<Minted | null> {
  if (fs.existsSync(path.join(w.stateDir, FIRST_RUN_FILE))) return null;
  const secret = readWebSecret(w.stateDir);
  if (!secret) throw new Error("no web.secret under the test's state dir yet");
  const code = mintLoginCode(secret);
  const c = checkLoginCode(code, secret);
  if (!c.ok) return null;
  const port = new URL(w.server).port;
  const reg = await asPerson(w.stateDir, () =>
    call(
      w.server,
      "POST",
      "/api/web/logins",
      { host: `localhost:${port}`, ...denAuth(w.stateDir) },
      JSON.stringify({ nonce: c.nonce, expiresAt: c.expiresAt }),
    ),
  );
  if (reg.status !== 200) return null;
  const r = await call(
    w.server,
    "GET",
    `/auth?c=${encodeURIComponent(code)}&next=${encodeURIComponent("/api/server-info")}`,
    { "sec-fetch-site": "none", ...w.via },
  );
  const pair = cookieSet(r);
  const ak = /#ak=([A-Za-z0-9_-]{43})/.exec(String(r.headers.location ?? ""));
  if (r.status !== 303 || !pair || !ak) return null;
  return { pair, approveKey: ak[1] };
}

interface Approver extends Minted {
  key: string;
}
const APPROVERS = new Map<string, Approver>();
const keyOf = (w: Where) => `${w.stateDir}|${w.origin}`;

export class ApproveRefused extends Error {
  constructor(
    readonly step: "session" | "approve",
    readonly status: number,
    readonly code: string | null,
  ) {
    super(`approve_refused step=${step} status=${status} code=${code}`);
    this.name = "ApproveRefused";
  }
}

function refused(step: ApproveRefused["step"], r: Reply): ApproveRefused {
  const code = parse(r).code;
  return new ApproveRefused(
    step,
    r.status,
    typeof code === "string" ? code : null,
  );
}

async function approved(
  w: Where,
  a: Approver,
): Promise<Minted | ApproveRefused> {
  const me = await call(w.server, "GET", "/api/session", {
    cookie: a.pair,
    "sec-fetch-site": "same-origin",
    ...w.via,
  });
  const csrf = parse(me).csrf;
  if (
    me.status !== 200 ||
    parse(me).signedIn !== true ||
    typeof csrf !== "string"
  )
    return refused("session", me);
  const ask = () =>
    call(
      w.server,
      "POST",
      "/api/signin/code",
      { origin: w.origin, ...w.via },
      "{}",
    );
  let asked = await ask();
  if (asked.status === 429) {
    const raised = await call(
      w.server,
      "POST",
      "/api/settings",
      {
        ...w.via,
        cookie: a.pair,
        origin: w.origin,
        "x-den-csrf": csrf,
        "sec-fetch-site": "same-origin",
      },
      JSON.stringify({ web_pairing: { requests_per_minute: 10_000 } }),
    );
    if (raised.status !== 200)
      throw new Error(`raising the request limit failed (${raised.status})`);
    asked = await ask();
  }
  const req = parse(asked);
  if (asked.status !== 200 || typeof req.id !== "string")
    throw new Error(`the signed-out page's request failed (${asked.status})`);
  const ok = await call(
    w.server,
    "POST",
    "/api/web/approve",
    {
      ...w.via,
      cookie: a.pair,
      origin: w.origin,
      "x-den-csrf": csrf,
      "x-den-approve-key": a.approveKey,
    },
    JSON.stringify({ code: req.code }),
  );
  if (ok.status !== 200) return refused("approve", ok);
  const done = await call(
    w.server,
    "GET",
    `/api/signin/code/${encodeURIComponent(req.id)}`,
    { "sec-fetch-site": "same-origin", ...w.via },
  );
  const pair = cookieSet(done);
  const ak = parse(done).approveKey;
  if (!pair || typeof ak !== "string")
    throw new Error(`the approved request set no session (${done.status})`);
  return { pair, approveKey: ak };
}

function written(w: Where): Approver {
  const secret = readWebSecret(w.stateDir);
  if (!secret) throw new Error("no web.secret under the test's state dir yet");
  const id = randomBytes(32).toString("base64url");
  const approveKey = randomBytes(32).toString("base64url");
  const key = createHmac("sha256", secret)
    .update("den-session-v1:" + id)
    .digest("hex");
  const file = path.join(w.stateDir, WEB_SESSIONS_FILE);
  let data: {
    v?: number;
    sessions?: Record<string, unknown>;
    usedCodes?: Record<string, number>;
  } = {};
  try {
    data = JSON.parse(fs.readFileSync(file, "utf-8")) as typeof data;
  } catch {
    /* empty */
  }
  const now = Date.now();
  const port = new URL(w.server).port;
  data = {
    v: 1,
    usedCodes: data.usedCodes ?? {},
    sessions: {
      ...(data.sessions ?? {}),
      [key]: {
        createdAt: now,
        lastSeenAt: now,
        userAgent: "test approver",
        csrf: randomBytes(32).toString("base64url"),
        host: w.named ? w.named.host : new URL(w.server).host,
        reach: w.named ? "edge" : "loopback",
        ...(w.named ? { secure: true } : {}),
        via: "link",
        approveKeyHash: approveKeyHash(approveKey),
      },
    },
  };
  fs.mkdirSync(w.stateDir, { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(data)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, file);
  const name = `${w.named ? "__Host-" : ""}den_session_${port}`;
  return { key: keyOf(w), pair: `${name}=${id}`, approveKey };
}

async function signOut(w: Where, a: Minted): Promise<void> {
  const me = await call(w.server, "GET", "/api/session", {
    cookie: a.pair,
    "sec-fetch-site": "same-origin",
    ...w.via,
  });
  const csrf = parse(me).csrf;
  if (typeof csrf !== "string") return;
  await call(
    w.server,
    "POST",
    "/api/session/logout",
    { ...w.via, cookie: a.pair, origin: w.origin, "x-den-csrf": csrf },
    "{}",
  );
}

async function mint(w: Where): Promise<Minted> {
  const k = keyOf(w);
  const prior = APPROVERS.get(k);
  const again = prior ? await approved(w, prior) : null;
  let s = again instanceof ApproveRefused ? null : again;
  if (!s) s = await firstRun(w);
  if (!s) {
    const a = written(w);
    const fresh = await approved(w, a);
    await signOut(w, a);
    if (fresh instanceof ApproveRefused) throw fresh;
    s = fresh;
  }
  APPROVERS.set(k, { key: k, ...s });
  return s;
}

export async function signedIn(
  stateDir: string,
  base: string,
  named?: NamedHost,
): Promise<SignedIn> {
  const server = new URL(base).origin;
  const origin = named ? `https://${named.host}` : server;
  const via: Record<string, string> = named
    ? { host: named.host, ...named.edge }
    : {};
  const m = await mint({ stateDir, server, origin, via, named });
  const pair = m.pair;
  const i = pair.indexOf("=");
  const name = pair.slice(0, i);
  const value = pair.slice(i + 1);
  const me = await call(server, "GET", "/api/session?welcome=1", {
    cookie: pair,
    "sec-fetch-site": "same-origin",
    ...via,
  });
  let csrf = "";
  if (me.status === 200) {
    const b = JSON.parse(me.body) as { csrf?: string; signedIn?: boolean };
    if (!b.signedIn || typeof b.csrf !== "string")
      throw new Error("the session isn't signed in");
    csrf = b.csrf;
  }
  return {
    cookie: pair,
    name,
    value,
    csrf,
    approveKey: m.approveKey,
    headers: { ...via, cookie: pair, origin, "x-den-csrf": csrf },
  };
}

interface CookieJar {
  addCookies(
    cookies: {
      name: string;
      value: string;
      url: string;
      httpOnly?: boolean;
      secure?: boolean;
      sameSite?: "Lax" | "Strict" | "None";
    }[],
  ): Promise<void>;
}

export async function signIn(
  context: CookieJar,
  stateDir: string,
  base: string,
): Promise<SignedIn> {
  const s = await signedIn(stateDir, base);
  await context.addCookies([
    {
      name: s.name,
      value: s.value,
      url: new URL(base).origin,
      httpOnly: true,
      ...(s.name.startsWith("__Host-") ? { secure: true } : {}),
      sameSite: "Lax",
    },
  ]);
  return s;
}

interface PageLike<R> extends Watchable {
  context(): CookieJar;
  url(): string;
  goto(
    url: string,
    opts?: {
      waitUntil?: "load" | "domcontentloaded" | "networkidle" | "commit";
    },
  ): Promise<R>;
}

export async function signInPage<R>(
  page: PageLike<R>,
  stateDir: string,
  base: string,
  next = "/",
  opts?: { waitUntil?: "load" | "domcontentloaded" | "networkidle" | "commit" },
): Promise<R> {
  return openLoaded(page, base, next, async () => {
    const s = await signIn(page.context(), stateDir, base);
    const u = new URL(next, base);
    u.hash = `ak=${s.approveKey}`;
    const here = page.url().split("#")[0];
    if (here === u.href.split("#")[0]) await page.goto("about:blank");
    return page.goto(u.href, opts);
  });
}
