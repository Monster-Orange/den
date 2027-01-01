import * as http from "http";
import { readRequest, rpcMethod } from "./hub-mcp-rpc.js";
import * as https from "https";
import { agentPrincipalOf } from "../sign-in/request-guard.js";
import { searchWithoutCsrf } from "../sign-in/page-token.js";
import { pathMatches } from "../sign-in/route-classes.js";
import { sendJson } from "../ui/server/http-helpers.js";
import { inboxAnswer, inboxOutdate } from "./hub-inbox-answers.js";

export const HUB_PROXY_PREFIX = "/hub";
const HUB_CALLBACK = "/hub/callback";

export const HUB_PROXY_PATHS: readonly string[] = [
  "/mcp",
  "/api/inbox",
  "/api/notifications",
  "/api/notifications/*",
  "/api/import/packs",
  "/api/import/packs/*",
  "/api/import/ds/*",
  "/api/reports/*",
  "/api/admin/fixtures/*",
  "/api/admin/fold/*",
  "/api/artifacts/*",
  "/f/*",
];

const READ_ONLY_PATHS: readonly string[] = ["/f/*"];

const SNIFF_BYTES = 64 * 1024;
const RESULT = /"result"\s*:/;

const METHODS = new Set(["GET", "HEAD", "POST", "PUT", "DELETE"]);

const FORWARD = [
  "accept",
  "content-type",
  "content-length",
  "transfer-encoding",
  "mcp-session-id",
  "mcp-protocol-version",
  "last-event-id",
];

const BACK = [
  "content-type",
  "content-length",
  "cache-control",
  "mcp-session-id",
  "retry-after",
  "location",
];

export interface HubUpstream {
  base: string;
  mcpUrl: string;
  headers: Record<string, string>;
}

export interface HubProxyDeps {
  served?: boolean;
  known?: (agentId: string) => unknown;
  outdate?: (agentId: string) => void;
  upstream: (who: {
    agentId: string;
    workspace: string;
    session: string;
  }) => Promise<
    HubUpstream | { refused: "agent_removed" | "agent_unreadable" } | null
  >;
  onMcpInit?: (agentId: string, o: { ok: boolean; error?: string }) => void;
  onMcpUse?: (agentId: string) => void;
  onMcpToolsList?: (
    agentId: string,
    o: { ok: boolean; error?: string },
  ) => void;
  onHubAnswer?: (
    agentId: string,
    o: { sub: string; status: number | null; error?: string },
  ) => void;
  whyNotConnected?: () => string | null;
}

export function hubProxyPath(pathname: string): string | null {
  if (!pathname.startsWith("/hub/") || pathname === HUB_CALLBACK) return null;
  return pathname.slice(HUB_PROXY_PREFIX.length);
}

export function hubProxyAllowed(sub: string): boolean {
  if (/(^|\/)\.\.?(\/|$)|%2f|%5c|\\/i.test(sub)) return false;
  if (/^\/api\/notifications(\/[^/]+)?\/read\/?$/i.test(sub)) return false;
  return HUB_PROXY_PATHS.some((r) => pathMatches(r, sub));
}

function quietly(note: () => void): void {
  try {
    note();
  } catch {
    /* empty */
  }
}

function inboxRead(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  o: { sub: string; rpc: string | null; agentId: string },
  deps: HubProxyDeps,
): HubProxyDeps {
  const method = (req.method ?? "GET").toUpperCase();
  if (method === "GET" && o.sub === "/api/inbox") {
    const known = searchWithoutCsrf(req.url ?? "/")
      ? null
      : (deps.known ?? inboxAnswer)(o.agentId);
    if (known !== null && known !== undefined) {
      sendJson(res, known);
      return { ...deps, served: true };
    }
  }
  const writes =
    method !== "GET" &&
    method !== "HEAD" &&
    (o.sub !== "/mcp" || o.rpc === "tools/call");
  const outdate = () => {
    if (writes) quietly(() => (deps.outdate ?? inboxOutdate)(o.agentId));
  };
  outdate();
  return {
    ...deps,
    onHubAnswer: (agent, answer) => {
      outdate();
      deps.onHubAnswer?.(agent, answer);
    },
  };
}

export async function handleHubProxy(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  deps: HubProxyDeps,
): Promise<boolean> {
  const sub = hubProxyPath(pathname);
  if (sub === null) return false;
  const method = (req.method ?? "GET").toUpperCase();
  const p = agentPrincipalOf(req);
  if (!p) {
    sendJson(
      res,
      {
        error:
          "Hub through Den is for agents, with their own Den token. A person opens Hub itself.",
        code: "agents_only",
      },
      403,
    );
    return true;
  }
  if (!hubProxyAllowed(sub) || !METHODS.has(method)) {
    sendJson(res, { error: `Den doesn't pass ${sub} to Hub.` }, 404);
    return true;
  }
  if (
    method !== "GET" &&
    method !== "HEAD" &&
    READ_ONLY_PATHS.some((r) => pathMatches(r, sub))
  ) {
    sendJson(
      res,
      { error: `Den passes only GET and HEAD for ${sub} to Hub.` },
      405,
    );
    return true;
  }
  const agentId = p.actor.slice("agent:".length);
  const sent =
    sub === "/mcp" && method === "POST" ? await readRequest(req) : null;
  const rpc = rpcMethod(sent);
  const init =
    (rpc === "initialize" || rpc === null) && !req.headers["mcp-session-id"];
  deps = inboxRead(req, res, { sub, rpc, agentId }, deps);
  if (deps.served) return true;
  const answered = (status: number | null, error?: string) => {
    if (!deps.onHubAnswer) return;
    try {
      deps.onHubAnswer(agentId, {
        sub,
        status,
        ...(error !== undefined ? { error } : {}),
      });
    } catch {
      /* empty */
    }
  };
  const noteInit = (ok: boolean, error?: string) => {
    if (!init) return;
    quietly(() =>
      deps.onMcpInit?.(
        agentId,
        ok ? { ok } : { ok, ...(error ? { error } : {}) },
      ),
    );
  };
  const listing = rpc === "tools/list" && !!deps.onMcpToolsList;
  let answer = "";
  let listed = false;
  const noteList = (ok: boolean, error?: string) => {
    if (!listing || listed) return;
    listed = true;
    try {
      deps.onMcpToolsList!(
        agentId,
        ok ? { ok } : { ok, ...(error ? { error } : {}) },
      );
    } catch {
      /* empty */
    }
  };
  const up = await deps
    .upstream({
      agentId,
      workspace: p.workspace,
      session: p.session.id ?? p.session.name,
    })
    .catch(() => null);
  if (req.socket.destroyed) {
    noteInit(false, "the agent stopped waiting for Den");
    return true;
  }
  if (up && "refused" in up) {
    const gone = up.refused === "agent_removed";
    answered(null, gone ? "agent removed" : "agent record unreadable");
    sendJson(
      res,
      gone
        ? {
            error:
              "This agent was removed, so Den doesn't call Hub for it. Nothing was sent.",
            code: "agent_removed",
          }
        : {
            error:
              "Den couldn't read this agent's record, so it didn't call Hub. Nothing was sent. Try again.",
            code: "agent_unreadable",
          },
      gone ? 403 : 503,
    );
    return true;
  }
  const why = up ? null : (deps.whyNotConnected?.() ?? null);
  if (!up && why) {
    noteInit(false, "Den couldn't read its Hub token");
    answered(null, why);
    sendJson(
      res,
      {
        error: `${why}. Hub is still connected: nothing for the person to do, and no need to reconnect. Try this call again after that.`,
        code: "hub_token_unreadable",
      },
      503,
    );
    return true;
  }
  if (!up) {
    noteInit(false, "hub isn't connected here");
    answered(null, "hub isn't connected here");
    sendJson(
      res,
      {
        error:
          "Hub isn't connected here. The person connects it in Settings › Hub.",
        code: "hub_not_connected",
      },
      503,
    );
    return true;
  }
  const query = searchWithoutCsrf(req.url ?? "/");
  const target = new URL(
    sub === "/mcp" ? up.mcpUrl : `${up.base.replace(/\/+$/, "")}${sub}`,
  );
  if (sub !== "/mcp") target.search = query;
  if (target.protocol !== "http:" && target.protocol !== "https:") {
    noteInit(false, "hub's address isn't http(s)");
    answered(null, "hub's address isn't http(s)");
    sendJson(res, { error: "Hub's address isn't http(s)." }, 502);
    return true;
  }
  const headers: Record<string, string | string[]> = {};
  for (const h of FORWARD) {
    const v = req.headers[h];
    if (v !== undefined) headers[h] = v;
  }
  Object.assign(headers, up.headers);
  const lib = target.protocol === "https:" ? https : http;
  await new Promise<void>((resolve) => {
    const out = lib.request(target, { method, headers }, (hubRes) => {
      const back: Record<string, string | string[]> = {};
      for (const h of BACK) {
        const v = hubRes.headers[h];
        if (v !== undefined) back[h] = v;
      }
      if (/^text\/event-stream/i.test(String(back["content-type"] ?? "")))
        back["x-accel-buffering"] = "no";
      const status = hubRes.statusCode ?? 502;
      answered(status);
      const statusLine = `hub (${status}): ${http.STATUS_CODES[status] ?? "error"}`;
      const encoded = !/^(identity)?$/i.test(
        String(hubRes.headers["content-encoding"] ?? "").trim(),
      );
      const ok = status >= 200 && status < 300;
      if (ok && (rpc === "tools/call" || (listing && encoded)))
        quietly(() => deps.onMcpUse?.(agentId));
      if (listing && encoded) listed = true;
      if (listing && !encoded) {
        hubRes.on("data", (c: Buffer) => {
          if (answer.length < SNIFF_BYTES) answer += c.toString("utf8");
        });
        hubRes.on("end", () =>
          !ok
            ? noteList(false, statusLine)
            : RESULT.test(answer)
              ? noteList(true)
              : noteList(false, "hub answered tools/list with an error"),
        );
      }
      noteInit(ok, statusLine);
      res.writeHead(status, back);
      res.flushHeaders?.();
      hubRes.pipe(res);
      hubRes.on("end", resolve);
      hubRes.on("error", () => {
        noteList(false, "hub's tool list didn't arrive");
        res.destroy();
        resolve();
      });
    });
    out.on("error", () => {
      noteList(false, "hub didn't answer");
      if (!res.headersSent) noteInit(false, "hub didn't answer");
      if (!res.headersSent) answered(null, "hub didn't answer");
      if (!res.headersSent)
        sendJson(
          res,
          { error: "Hub didn't answer.", code: "hub_unreachable" },
          502,
        );
      else res.destroy();
      resolve();
    });
    res.on("close", () => {
      if (!res.writableFinished)
        noteList(false, "hub's tool list didn't arrive");
      if (!res.writableFinished) out.destroy();
      resolve();
    });
    if (sent) out.end(sent);
    else if (method === "GET" || method === "HEAD") out.end();
    else req.pipe(out);
  });
  return true;
}
