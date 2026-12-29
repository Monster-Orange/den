import { product } from "../../shared/product.js";
import { cliAuthHeaders } from "../../sign-in/web-secret.js";
import {
  foreignServerMessage,
  identifyServer,
  type OwnServer,
  type ServerIdentity,
  webReadyWaits,
} from "../../edge/server-identity.js";
import { LIFECYCLE_CMDS, Refusal } from "./guards.js";

export type Query = Record<string, string | string[] | undefined>;

export class DenWebDown extends Error {
  constructor(baseUrl: string, cli: string) {
    super(
      `The ${product().title} web server is not running at ${baseUrl}. ` +
        `Start it with \`${cli} web up\` (the MCP server never starts it for you).`,
    );
    this.name = "DenWebDown";
  }
}

export class ForeignWebServer extends Error {
  constructor(
    readonly port: number,
    readonly who: string,
  ) {
    super(
      `${foreignServerMessage(port, who)}; not this distribution's server. ` +
        `Nothing was read from it. Point web.port (or --port) at this distribution's server.`,
    );
    this.name = "ForeignWebServer";
  }
}

export class UnidentifiedWebServer extends Error {
  constructor(
    readonly port: number,
    readonly id: Extract<ServerIdentity, { kind: "unresponsive" }> = {
      kind: "unresponsive",
    },
    readonly waitMs?: number,
  ) {
    const after = id.waitedMs !== undefined ? ` after ${id.waitedMs} ms` : "";
    const what =
      id.why === "timeout"
        ? `no answer to /api/server-info within ${(waitMs ?? id.waitedMs ?? 0) / 1000} s (web.tools_probe_seconds)`
        : id.why === "error"
          ? `/api/server-info failed with ${id.code ?? "an unknown error"}${after}`
          : id.why === "empty"
            ? `an empty answer to /api/server-info${after}, as from a Den still starting`
            : "no answer to /api/server-info";
    super(
      `port ${port}: ${what}. What answers there is not known to be this distribution's, ` +
        `so nothing was read from it. The next call checks again.`,
    );
    this.name = "UnidentifiedWebServer";
  }
}

export const IDENTITY_TTL_MS = 30_000;

export interface IdentityCheck {
  own: OwnServer;
  identify?: (port: number, own: OwnServer) => Promise<ServerIdentity>;
  ttlMs?: number;
  timeoutMs?: () => number;
  now?: () => number;
}

export class DenHttpError extends Error {
  constructor(
    readonly method: string,
    readonly path: string,
    readonly status: number,
    readonly body: string,
  ) {
    super(`${method} ${path} → ${status}: ${body}`);
    this.name = "DenHttpError";
  }
}

export function errorText(body: string, requestId?: string | null): string {
  try {
    const j = JSON.parse(body) as {
      error?: unknown;
      code?: unknown;
      requestId?: unknown;
    };
    if (j && typeof j.error === "string")
      return (
        j.error +
        (typeof j.requestId === "string" ? ` (request id ${j.requestId})` : "")
      );
  } catch {
    /* empty */
  }
  return requestId && !body.includes(requestId)
    ? `${body} (request id ${requestId})`
    : body;
}

const READ_ROUTES = new Set([
  "/api/health",
  "/api/services",
  "/api/applications",
  "/api/graph",
  "/api/workspaces",
  "/api/environments",
  "/api/logs/search",
  "/api/service/taillog",
  "/api/service/logs",
  "/api/modules",
  "/api/test-sources",
  "/api/security/latest",
  "/api/security/plan",
  "/api/release/status",
  "/api/release/runs",
  "/api/server-agent/update",
  "/api/manifest/validate",
  "/api/stacks",
  "/api/edge",
  "/api/server-info",
  "/api/onboard/status",
  "/api/onboard/repos",
  "/api/onboard/manifest",
  "/api/notifications",
  "/api/report",
  "/api/agents/self/app-feeds",
]);

const ACTION_ROUTES: Record<string, string> = {
  "/api/activity": "POST",
  "/api/service/exec": "GET",
  "/api/run": "GET",
  "/api/workspace/sync": "POST",
  "/api/approvals": "POST",
  "/api/agents/self/attention": "POST",
  "/api/notifications/withdraw": "POST",
  "/api/agents/self/view": "POST",
  "/api/agents/self/worktree-runs/end": "POST",
  "/api/agents/self/issue-write": "POST",
  "/api/agents/self/review-ok": "POST",
  "/api/verify/plan": "POST",
  "/api/verify/run": "POST",
  "/api/report/drafts": "POST",
};

const ACTION_ROUTE_PATTERNS: { re: RegExp; method: string }[] = [
  { re: /^\/api\/approvals\/[A-Za-z0-9_-]{16}$/, method: "GET" },
  { re: /^\/api\/approvals\/[A-Za-z0-9_-]{16}\/withdraw$/, method: "POST" },
  {
    re: /^\/api\/workspaces\/[A-Za-z0-9._-]{1,64}\/agents\/[A-Za-z0-9._-]{1,64}\/resume$/,
    method: "POST",
  },
  {
    re: /^\/api\/workspaces\/[A-Za-z0-9._-]{1,64}\/conversations$/,
    method: "GET",
  },
  {
    re: /^\/api\/workspaces\/[A-Za-z0-9._-]{1,64}\/agents\/[A-Za-z0-9._-]{1,64}\/helpers(?:\/[A-Za-z0-9_-]{1,128})?$/,
    method: "GET",
  },
  { re: /^\/api\/agents\/self\/github-watches$/, method: "GET" },
  { re: /^\/api\/agents\/self\/github-watches$/, method: "POST" },
  { re: /^\/api\/agents\/self\/github-watches\/cancel$/, method: "POST" },
  { re: /^\/api\/report\/shots\/[a-f0-9]{16}$/, method: "GET" },
  {
    re: /^\/api\/agents\/self\/app-feeds\/[a-z0-9][a-z0-9_-]{0,39}$/,
    method: "GET",
  },
  {
    re: /^\/api\/workspaces\/[A-Za-z0-9._-]{1,64}\/agents\/[A-Za-z0-9._-]{1,64}\/tools$/,
    method: "GET",
  },
  {
    re: /^\/api\/workspaces\/[A-Za-z0-9._-]{1,64}\/conversations\/[A-Za-z0-9][A-Za-z0-9_-]{0,127}\/import$/,
    method: "POST",
  },
];

export function assertAllowedRequest(
  method: string,
  path: string,
  query: Query,
): void {
  const ok =
    (READ_ROUTES.has(path) &&
      (method === "GET" ||
        (method === "POST" && path === "/api/manifest/validate"))) ||
    ACTION_ROUTES[path] === method ||
    ACTION_ROUTE_PATTERNS.some((r) => r.method === method && r.re.test(path));
  if (!ok) throw new Refusal(`${method} ${path} is not exposed to agents.`);
  if (path === "/api/service/exec") {
    const cmd = String(query.cmd ?? "");
    if (!(LIFECYCLE_CMDS as readonly string[]).includes(cmd))
      throw new Refusal(
        `service/exec "${cmd}" refused: only ${LIFECYCLE_CMDS.join(", ")}.`,
      );
    if (query.env !== "local")
      throw new Refusal("service/exec refused: env=local only.");
  }
}

export interface SseEvent {
  type?: string;
  text?: string;
  exitCode?: number;
  [k: string]: unknown;
}

export interface StreamOpts {
  method?: "GET" | "POST";
  maxLines: number;
  timeoutMs: number;
  idleMs?: number;
  stopOn?: (e: SseEvent) => boolean;
}

export interface StreamResult {
  events: SseEvent[];
  lines: string[];
  ended: "done" | "closed" | "limit" | "timeout" | "idle" | "stopped";
  exitCode?: number;
}

export interface DenApi {
  baseUrl: string;
  get(
    path: string,
    query?: Query,
    method?: "GET" | "POST",
    body?: unknown,
    headers?: Record<string, string>,
  ): Promise<unknown>;
  stream(path: string, query: Query, opts: StreamOpts): Promise<StreamResult>;
}

function buildUrl(base: string, path: string, query: Query = {}): string {
  const u = new URL(path, base);
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined) continue;
    for (const one of Array.isArray(v) ? v : [v]) u.searchParams.append(k, one);
  }
  return u.toString();
}

function isConnectionError(e: unknown): boolean {
  const err = e as { name?: string; cause?: { code?: string } };
  if (err?.name === "AbortError") return false;
  const code = err?.cause?.code ?? "";
  return (
    err?.name === "TypeError" ||
    ["ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "EHOSTUNREACH"].includes(code)
  );
}

const OUTPUT_TYPES = new Set(["line", "cmd", "error"]);

export function createDenApi(opts: {
  baseUrl: string;
  cli: string;
  headers: () => Record<string, string>;
  identity?: IdentityCheck;
  auth?: () => Record<string, string>;
}): DenApi {
  const { baseUrl, cli } = opts;
  const { hostname } = new URL(baseUrl);
  const port = Number(new URL(baseUrl).port) || 80;
  let vouchedAt: number | null = null;
  let checking: Promise<void> | null = null;

  async function ensureOurs(): Promise<void> {
    const check = opts.identity;
    if (!check) return;
    const now = check.now ?? Date.now;
    if (
      vouchedAt !== null &&
      now() - vouchedAt < (check.ttlMs ?? IDENTITY_TTL_MS)
    )
      return;
    checking ??= (async () => {
      const waitMs = (
        check.timeoutMs ?? (() => webReadyWaits().toolsProbeMs)
      )();
      const id = await (
        check.identify ??
        ((p: number, o: OwnServer) => identifyServer(p, o, waitMs, hostname))
      )(port, check.own);
      if (id.kind === "ours") {
        vouchedAt = now();
        return;
      }
      vouchedAt = null;
      if (id.kind === "foreign") throw new ForeignWebServer(port, id.who);
      if (id.kind === "none") throw new DenWebDown(baseUrl, cli);
      throw new UnidentifiedWebServer(port, id, waitMs);
    })().finally(() => {
      checking = null;
    });
    return checking;
  }

  async function request(
    method: string,
    path: string,
    query: Query,
    signal?: AbortSignal,
    body?: unknown,
    extra: Record<string, string> = {},
  ): Promise<Response> {
    assertAllowedRequest(method, path, query);
    await ensureOurs();
    try {
      const res = await fetch(buildUrl(baseUrl, path, query), {
        method,
        headers: {
          ...extra,
          ...opts.headers(),
          ...(opts.auth ?? cliAuthHeaders)(),
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal,
      });
      if (!res.ok) {
        throw new DenHttpError(
          method,
          path,
          res.status,
          errorText(
            (await res.text()).slice(0, 2000),
            res.headers.get("x-request-id"),
          ),
        );
      }
      return res;
    } catch (e) {
      if (isConnectionError(e)) {
        vouchedAt = null;
        throw new DenWebDown(baseUrl, cli);
      }
      throw e;
    }
  }

  return {
    baseUrl,

    async get(path, query = {}, method = "GET", body, headers) {
      const res = await request(method, path, query, undefined, body, headers);
      const text = await res.text();
      try {
        return JSON.parse(text) as unknown;
      } catch {
        return text;
      }
    },

    async stream(path, query, s) {
      const ac = new AbortController();
      const res = await request(s.method ?? "GET", path, query, ac.signal);
      const events: SseEvent[] = [];
      const lines: string[] = [];
      let exitCode: number | undefined;
      let ended: StreamResult["ended"] = "closed";
      let stop = false;

      const finish = (why: StreamResult["ended"]): void => {
        if (stop) return;
        stop = true;
        ended = why;
        ac.abort();
      };
      const overall = setTimeout(() => finish("timeout"), s.timeoutMs);
      let idle: ReturnType<typeof setTimeout> | undefined;
      const bumpIdle = (): void => {
        if (!s.idleMs) return;
        if (idle) clearTimeout(idle);
        idle = setTimeout(() => finish("idle"), s.idleMs);
      };
      bumpIdle();

      const onEvent = (e: SseEvent): void => {
        events.push(e);
        if (OUTPUT_TYPES.has(String(e.type)) && typeof e.text === "string") {
          for (const l of e.text.replace(/\n+$/, "").split("\n")) {
            if (lines.length >= s.maxLines) return finish("limit");
            lines.push(l);
          }
          if (lines.length >= s.maxLines) return finish("limit");
        }
        if (e.type === "done") {
          if (typeof e.exitCode === "number") exitCode = e.exitCode;
          return finish("done");
        }
        if (s.stopOn?.(e)) finish("stopped");
      };

      try {
        const reader = res.body?.getReader();
        const decoder = new TextDecoder();
        let buf = "";
        while (reader && !stop) {
          const { value, done } = await reader.read();
          if (done) break;
          bumpIdle();
          buf += decoder.decode(value, { stream: true });
          let i: number;
          while (!stop && (i = buf.indexOf("\n\n")) !== -1) {
            const chunk = buf.slice(0, i);
            buf = buf.slice(i + 2);
            const data = chunk
              .split("\n")
              .filter((l) => l.startsWith("data:"))
              .map((l) => l.slice(5).trimStart())
              .join("\n");
            if (!data) continue;
            try {
              onEvent(JSON.parse(data) as SseEvent);
            } catch {
              onEvent({ type: "line", text: data });
            }
          }
        }
      } catch (e) {
        if (!stop) throw e;
      } finally {
        clearTimeout(overall);
        if (idle) clearTimeout(idle);
        if (!stop) ac.abort();
      }
      return {
        events,
        lines,
        ended,
        ...(exitCode !== undefined ? { exitCode } : {}),
      };
    },
  };
}
