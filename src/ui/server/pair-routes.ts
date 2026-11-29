import type * as http from "http";
import type { PairRequests, PairView } from "./pair-requests.js";

export interface PairRouteDeps {
  pairs: PairRequests;
  sendJson: (res: http.ServerResponse, body: unknown, status?: number) => void;
  readBody: (req: http.IncomingMessage) => Promise<string>;
  signIn: (req: http.IncomingMessage) => { cookie: string; approveKey: string };
  client: (req: http.IncomingMessage) => string | undefined;
  clientName?: (client: string) => Promise<string | null>;
  approver: (
    req: http.IncomingMessage,
  ) => { status: number; code: string; error: string } | null;
  linkEnded?: (
    link: string,
    how: "denied" | "signed-in",
    req: http.IncomingMessage,
  ) => void;
  audit: (
    req: http.IncomingMessage,
    verb: "approve" | "deny",
    detail: string,
    refused?: string,
  ) => void;
}

const POLL_PATH = /^\/api\/signin\/code\/([A-Za-z0-9_-]{16,64})$/;
const WITHDRAW_PATH = /^\/api\/signin\/code\/([A-Za-z0-9_-]{16,64})\/withdraw$/;

export function isPairRoute(pathname: string): boolean {
  return (
    pathname === "/api/signin/code" ||
    POLL_PATH.test(pathname) ||
    WITHDRAW_PATH.test(pathname) ||
    pathname === "/api/web/waiting" ||
    pathname === "/api/web/approve" ||
    pathname === "/api/web/deny"
  );
}

function waitingJson(v: PairView): Record<string, unknown> {
  return {
    ref: v.ref,
    device: v.device,
    ...(v.client ? { client: v.client } : {}),
    ...(v.clientName ? { clientName: v.clientName } : {}),
    ...(v.host ? { host: v.host } : {}),
    createdAt: new Date(v.createdAt).toISOString(),
    expiresAt: new Date(v.expiresAt).toISOString(),
    ...(v.link ? { fromLink: true } : {}),
    ...(v.linkAt ? { fromLogin: new Date(v.linkAt).toISOString() } : {}),
  };
}

export function denAddressOf(req: http.IncomingMessage): string | undefined {
  const h = req.headers?.host;
  if (typeof h !== "string" || h.length > 255) return undefined;
  return /^(\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9.-]+)(:\d{1,5})?$/.test(h)
    ? h.toLowerCase()
    : undefined;
}

export const CREATE_REFUSED: Record<
  "rate_limited" | "full",
  { status: number; code: string; error: string }
> = {
  rate_limited: {
    status: 429,
    code: "too_many_requests",
    error:
      "Too many sign-in requests from this address. Wait a minute, then try again.",
  },
  full: {
    status: 503,
    code: "too_many_waiting",
    error:
      "Too many devices are waiting to be approved. Wait a few minutes, then try again.",
  },
};

const ERRORS: Record<string, { status: number; error: string }> = {
  malformed: {
    status: 400,
    error:
      "That isn't a code: it is six letters and digits, like K7Q-42M (the signed-out page shows it).",
  },
  wrong: {
    status: 400,
    error:
      "That code doesn't match the one on that device's screen. Check it and type it again.",
  },
  unknown: {
    status: 404,
    error:
      "No device is waiting with that code. Check the code on the other computer's page; it may have been used or replaced.",
  },
  expired: {
    status: 410,
    error:
      "That code expired. On the other computer, click Get a new code and approve the new one.",
  },
  ended: {
    status: 410,
    error:
      "That request has ended: that computer closed its page or is already signed in. Nothing was allowed.",
  },
  rate_limited: {
    status: 429,
    error: "Too many approve attempts. Wait a minute and try again.",
  },
};

export async function handlePairRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  deps: PairRouteDeps,
): Promise<boolean> {
  const method = (req.method ?? "GET").toUpperCase();
  res.setHeader("Cache-Control", "no-store");

  if (pathname === "/api/signin/code" && method === "POST") {
    const client = deps.client(req);
    const r = deps.pairs.tryCreate({
      userAgent: req.headers["user-agent"],
      client,
      host: denAddressOf(req),
    });
    if (!r.ok) {
      const e = CREATE_REFUSED[r.error];
      deps.sendJson(res, { ok: false, code: e.code, error: e.error }, e.status);
      return true;
    }
    deps.sendJson(res, {
      ok: true,
      id: r.id,
      ref: r.ref,
      code: r.code,
      expiresAt: new Date(r.expiresAt).toISOString(),
      expiresIn: Math.max(0, r.expiresAt - Date.now()),
    });
    if (client && deps.clientName) {
      const ref = r.ref;
      deps.clientName(client).then(
        (n) => {
          if (n) deps.pairs.setClientName(ref, n);
        },
        () => {},
      );
    }
    return true;
  }
  const p = POLL_PATH.exec(pathname);
  if (p && method === "DELETE") {
    deps.sendJson(res, { ok: true, withdrawn: deps.pairs.withdraw(p[1]) });
    return true;
  }
  const w = WITHDRAW_PATH.exec(pathname);
  if (w && method === "POST") {
    req.resume();
    deps.sendJson(res, { ok: true, withdrawn: deps.pairs.withdraw(w[1]) });
    return true;
  }
  if (p && (method === "GET" || method === "HEAD")) {
    const v = deps.pairs.get(p[1]);
    if (!v) {
      deps.sendJson(
        res,
        {
          ok: false,
          state: "gone",
          code: "not_found",
          error: "That request ended. Get a new code.",
        },
        404,
      );
      return true;
    }
    if (v.state === "approved") {
      const s = deps.signIn(req);
      const claimed = deps.pairs.claim(p[1]);
      if (!claimed) {
        deps.sendJson(res, { ok: false, state: "gone" }, 404);
        return true;
      }
      if (claimed.link) deps.linkEnded?.(claimed.link, "signed-in", req);
      res.setHeader("Set-Cookie", s.cookie);
      res.setHeader("Cache-Control", "no-store");
      deps.sendJson(res, { ok: true, state: "ok", approveKey: s.approveKey });
      return true;
    }
    deps.sendJson(res, {
      ok: v.state === "pending",
      state: v.state,
      expiresAt: new Date(v.expiresAt).toISOString(),
    });
    return true;
  }

  if (
    pathname === "/api/web/waiting" &&
    (method === "GET" || method === "HEAD")
  ) {
    deps.sendJson(res, { waiting: deps.pairs.waiting().map(waitingJson) });
    return true;
  }

  if (
    (pathname === "/api/web/approve" || pathname === "/api/web/deny") &&
    method === "POST"
  ) {
    const verb = pathname === "/api/web/approve" ? "approve" : "deny";
    const refused = deps.approver(req);
    if (refused) {
      req.resume();
      deps.audit(req, verb, "a waiting device", refused.code);
      deps.sendJson(
        res,
        { ok: false, code: refused.code, error: refused.error },
        refused.status,
      );
      return true;
    }
    let body: { code?: unknown; ref?: unknown } = {};
    try {
      body = (JSON.parse((await deps.readBody(req)) || "{}") ??
        {}) as typeof body;
      if (typeof body !== "object" || Array.isArray(body)) throw new Error();
    } catch {
      deps.sendJson(
        res,
        {
          ok: false,
          code: "bad_request",
          error: "the body must be JSON: { code }",
        },
        400,
      );
      return true;
    }
    const ref = body.ref;
    const code = body.code;
    if (
      (ref !== undefined &&
        (typeof ref !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(ref))) ||
      (code !== undefined && (typeof code !== "string" || code.length > 32)) ||
      (ref === undefined && code === undefined)
    ) {
      deps.sendJson(
        res,
        {
          ok: false,
          code: "bad_request",
          error: "the body is { ref, code }: the request, and its code",
        },
        400,
      );
      return true;
    }
    const pick = {
      ...(ref !== undefined ? { ref } : {}),
      ...(code !== undefined ? { code } : {}),
    };
    const r =
      verb === "approve" ? deps.pairs.approve(pick) : deps.pairs.deny(pick);
    if (!r.ok) {
      const e =
        ERRORS[r.error === "unknown" && ref !== undefined ? "ended" : r.error];
      deps.audit(req, verb, "a waiting device", e.error);
      deps.sendJson(
        res,
        {
          ok: false,
          code: r.error === "unknown" && ref !== undefined ? "ended" : r.error,
          error: e.error,
        },
        e.status,
      );
      return true;
    }
    if (verb === "deny" && r.request.link)
      deps.linkEnded?.(r.request.link, "denied", req);
    const who = [r.request.device, r.request.client].filter(Boolean).join(", ");
    deps.audit(req, verb, `a waiting device (${who})`);
    deps.sendJson(res, { ok: true, ...waitingJson(r.request) });
    return true;
  }
  return false;
}
