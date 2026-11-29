import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as http from "http";
import * as path from "path";
import {
  removeFrameTmp,
  startFrameServer,
  type FrameServer,
} from "./helpers/error-frame-server.js";
import { signInUrl } from "./helpers/den-auth.js";
import { wsConnect } from "./helpers/ws-client.js";

let s: FrameServer;
let stateDir = "";
let cookie = "";
let sessionCsrf = "";
let anonCsrf: string | null = null;

interface Reply {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

function raw(
  method: string,
  p: string,
  headers: Record<string, string> = {},
  body?: string,
): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const r = http.request(
      {
        host: "localhost",
        port: s.port,
        path: p,
        method,
        agent: false,
        timeout: 15_000,
        setHost: false,
        headers: {
          host: `localhost:${s.port}`,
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
        if (String(res.headers["content-type"]).includes("event-stream")) {
          res.destroy();
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: "",
          });
          return;
        }
        let text = "";
        res.on("data", (d: Buffer) => (text += d.toString()));
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: text,
          }),
        );
      },
    );
    r.on("error", reject);
    r.on("timeout", () => r.destroy(new Error(`timeout: ${method} ${p}`)));
    if (body !== undefined) r.write(body);
    r.end();
  });
}

function codeOf(r: Reply): string | null {
  try {
    return (JSON.parse(r.body) as { code?: string }).code ?? null;
  } catch {
    return null;
  }
}

function pageHeaders(csrf: string): Record<string, string> {
  return {
    origin: `http://localhost:${s.port}`,
    "sec-fetch-site": "same-origin",
    "x-den-csrf": csrf,
  };
}

function tokens(): string[] {
  return [...(anonCsrf ? [anonCsrf] : []), sessionCsrf];
}

beforeAll(async () => {
  s = await startFrameServer({ prefix: "den-signin-machine-" });
  stateDir = path.join(s.tmp, "den-home");
  const anon = await raw("GET", "/api/session", {
    "sec-fetch-site": "same-origin",
  });
  anonCsrf = (JSON.parse(anon.body) as { csrf: string | null }).csrf;
  const link = new URL(signInUrl(stateDir, s.base));
  const auth = await raw("GET", link.pathname + link.search, {
    "sec-fetch-site": "none",
  });
  expect(auth.status).toBe(303);
  const set = ([] as string[]).concat(auth.headers["set-cookie"] ?? []);
  const c = set.find((x) => x.startsWith(`den_session_${s.port}=`));
  expect(!!c).toBe(true);
  cookie = c!.split(";")[0];
  const me = await raw("GET", "/api/session", {
    cookie,
    "sec-fetch-site": "same-origin",
  });
  const b = JSON.parse(me.body) as { csrf: string; signedIn: boolean };
  expect(b.signedIn).toBe(true);
  sessionCsrf = b.csrf;
}, 60_000);

afterAll(async () => {
  await s?.stop();
  removeFrameTmp(s);
});

const WRITES: { what: string; method: string; path: string; body?: string }[] =
  [
    {
      what: "a terminal start",
      method: "POST",
      path: "/api/workspaces/default/sessions",
      body: "{}",
    },
    {
      what: "an agent start",
      method: "POST",
      path: "/api/workspaces/default/agents",
      body: '{"runtime":"claude"}',
    },
    {
      what: "Allow",
      method: "POST",
      path: "/api/approvals/no-such-id/decide",
      body: '{"decision":"allow"}',
    },
    {
      what: "a held write",
      method: "POST",
      path: "/api/approvals",
      body: '{"action":"workspace_create","args":{}}',
    },
    {
      what: "a settings write",
      method: "POST",
      path: "/api/settings",
      body: '{"path":"web.login_link_ttl","value":"60s"}',
    },
    {
      what: "a gate route",
      method: "POST",
      path: "/api/gate-slots/end",
      body: '{"id":"no-such-slot"}',
    },
  ];

describe("no sign-in on this machine: nothing changes, no shell", () => {
  it("GET /api/session hands no CSRF token without a session", async () => {
    const r = await raw("GET", "/api/session", {
      "sec-fetch-site": "same-origin",
      origin: `http://localhost:${s.port}`,
    });
    expect(r.status).toBe(200);
    const b = JSON.parse(r.body) as {
      csrf: string | null;
      signedIn: boolean;
      reason?: string;
    };
    expect(b.csrf).toBeNull();
    expect(b.signedIn).toBe(false);
    expect(typeof b.reason).toBe("string");
  });

  for (const w of WRITES)
    it(`${w.what} answers 401 signin_required`, async () => {
      for (const t of tokens()) {
        const r = await raw(w.method, w.path, pageHeaders(t), w.body);
        expect({ status: r.status, code: codeOf(r) }).toEqual({
          status: 401,
          code: "signin_required",
        });
      }
    });

  it("a GET that runs something answers 401 signin_required", async () => {
    for (const t of tokens()) {
      const r = await raw(
        "GET",
        "/api/workspace/exec?cmd=true",
        pageHeaders(t),
      );
      expect({ status: r.status, code: codeOf(r) }).toEqual({
        status: 401,
        code: "signin_required",
      });
    }
  });

  it("a terminal's input (the WebSocket) answers 401 signin_required", async () => {
    for (const t of tokens()) {
      const r = await wsConnect(s.port, "/api/sessions/no-such/io", {
        host: `localhost:${s.port}`,
        origin: `http://localhost:${s.port}`,
        "sec-websocket-protocol": `den.term, den.csrf.${t}`,
      });
      if (r.ok) r.ws.destroy();
      expect(r.ok ? 101 : { status: r.status, code: r.body.code }).toEqual({
        status: 401,
        code: "signin_required",
      });
    }
  });
});

describe("signed in on this machine: the same requests pass the check", () => {
  for (const w of WRITES)
    it(`${w.what} is not refused for sign-in`, async () => {
      const r = await raw(
        w.method,
        w.path,
        { ...pageHeaders(sessionCsrf), cookie },
        w.body,
      );
      expect(codeOf(r)).not.toBe("signin_required");
      expect(codeOf(r)).not.toBe("csrf");
    });

  it("a reload keeps the session", async () => {
    const r = await raw("GET", "/", {
      cookie,
      "sec-fetch-site": "none",
      "sec-fetch-dest": "document",
    });
    expect(r.status).toBe(200);
    const me = await raw("GET", "/api/session", {
      cookie,
      "sec-fetch-site": "same-origin",
    });
    expect((JSON.parse(me.body) as { signedIn: boolean }).signedIn).toBe(true);
  });
});
