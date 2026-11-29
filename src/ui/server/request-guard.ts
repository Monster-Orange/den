import { timingSafeEqual, createHash } from "crypto";
import type * as http from "http";
import { readMcpConfig, type InstallMode } from "../../shared/den-config.js";
import { installModeNow } from "../../shared/gates/browser-container.js";
import { scopeReaches, scopeWords } from "../../shared/agents/scope-rule.js";
import { isServerScope } from "../../shared/agents/server-agent.js";
import { LIFECYCLE_CMDS } from "../mcp/guards.js";
import {
  AGENT_IMPORT_HELD,
  agentImportRefusal,
  agentImportTarget,
  agentResumeRefusal,
  agentResumeTarget,
} from "./agent-resume-grant.js";
import * as net from "net";
import * as os from "os";
import {
  actorFromHeaders,
  type Actor,
  type AgentActor,
} from "../../shared/agent-actor.js";
import { osUser } from "../../shared/web/web-secret.js";
import { FIXTURE_PRINCIPAL } from "../../shared/fixture-person.js";
import {
  OPERATOR_PRINCIPAL,
  type OperatorAct,
} from "../../shared/test-operator.js";
import {
  notTestBedRefusal,
  TEST_PERSON_HEADER,
  testPersonCredentialRefusal,
} from "../../shared/test-person.js";

export const AGENT_VIEW_CLIENT = "page view (read-only)";
import { RUNNER_TOKEN_PREFIX } from "../../shared/gates/runner-tokens.js";
import { isDockerBridgeAddress } from "../../shared/edge/docker-bridge.js";
export { isDockerBridgeAddress };
import {
  EMBED_KEY_ROUTES,
  RUNNER_ROUTES,
  isMutatingGet,
  pathMatches,
  ROUTES,
  routeClass,
  SIGNIN_CSRF_FREE,
  SIGNIN_ID_BEACONS,
  SIGNIN_ID_DELETES,
  SIGNIN_FREE,
  SIGNIN_GETS,
  type RouteClass,
} from "./route-classes.js";

export const CSRF_HEADER = "x-den-csrf";
const READS = new Set(["GET", "HEAD"]);
const changes = (method: string) => !READS.has(method);

export interface AgentPrincipal {
  kind: "agent";
  actor: `agent:${string}`;
  workspace: string;
  grants: readonly string[];
  session: { name: string; id?: string };
}

export interface RunnerPrincipal {
  kind: "gate-runner";
  id: string;
  name: string;
}

export type Principal =
  | {
      kind: "person";
      actor: `person:${string}`;
      testPerson?: true;
    }
  | AgentPrincipal
  | {
      kind: "person-browser";
      session?: string;
      fixture?: true;
      view?: { agent: string; workspace: string };
    }
  | RunnerPrincipal;

export interface GuardSession {
  key: string;
  csrf: string;
  approveKeyHash?: string;
  secure?: boolean;
  via?: string;
  agent?: string;
  agentWorkspace?: string;
}

export type Via = "loopback" | "edge" | "lan";

export interface GuardContext {
  port: number;
  loopbackNames: readonly string[];
  edgeHosts: () => readonly string[];
  lanHosts?: () => readonly string[];
  verifyBearer: (
    token: string,
    req: http.IncomingMessage,
  ) => `person:${string}` | AgentPrincipal | "revoked" | "elsewhere" | null;
  verifyRunner?: (
    token: string,
  ) => { id: string; name: string } | "revoked" | null;
  session?: (req: http.IncomingMessage, via: Via) => GuardSession | null;
  loopbackSessions?: () => boolean;
  peerIsLoopback?: (req: http.IncomingMessage) => boolean;
  peerIsEdge?: (req: http.IncomingMessage) => boolean;
  localNet?: () => LocalNet;
  exposed?: boolean;
  edgeUnattested?: "local" | "signin";
  edgeProved?: (req: http.IncomingMessage) => boolean;
  edgeStarting?: () => boolean;
  testBed?: () => boolean;
}

export type GuardResult =
  | {
      ok: true;
      principal: Principal | null;
      via: Via;
      beyond: boolean;
      edgeLocal: boolean;
      session: GuardSession | null;
      ending?: GuardSession;
      client?: string;
    }
  | {
      ok: false;
      status: 401 | 403 | 421 | 503;
      code:
        | "misdirected"
        | "unauthorized"
        | "token_revoked"
        | "agent_token_elsewhere"
        | "signin_required"
        | "origin_rejected"
        | "csrf"
        | "cross_site"
        | "agent_forbidden"
        | "embed_key_scope"
        | "runner_scope"
        | "test_person_refused"
        | "not_test_bed"
        | "edge_starting";
      error: string;
      scope?: SigninScope;
      via?: Via;
      beyond?: boolean;
      principal?: Principal;
    };

export function parseHostHeader(
  raw: string,
): { name: string; port: number | null } | null {
  const v = raw.trim().toLowerCase();
  if (!v) return null;
  const m = /^(\[[0-9a-f:.]+\]|[^:[\]]+)(?::(\d{1,5}))?$/.exec(v);
  if (!m) return null;
  return {
    name: m[1].replace(/\.$/, ""),
    port: m[2] === undefined ? null : Number(m[2]),
  };
}

export function hostAllowed(
  raw: string | undefined,
  ctx: Pick<GuardContext, "port" | "loopbackNames" | "edgeHosts" | "lanHosts">,
): Via | null {
  if (!raw) return null;
  const h = parseHostHeader(raw);
  if (!h) return null;
  if (ctx.loopbackNames.includes(h.name) && h.port === ctx.port)
    return "loopback";
  if (ctx.edgeHosts().includes(h.name)) return "edge";
  if (h.port === ctx.port && (ctx.lanHosts?.() ?? []).includes(h.name))
    return "lan";
  return null;
}

export function originAllowed(
  raw: string | undefined,
  ctx: Pick<GuardContext, "port" | "loopbackNames" | "edgeHosts" | "lanHosts">,
): boolean {
  if (!raw) return false;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return false;
  if (u.username || u.password || (u.pathname && u.pathname !== "/"))
    return false;
  const port = u.port || (u.protocol === "https:" ? "443" : "80");
  return hostAllowed(`${u.hostname}:${port}`, ctx) !== null;
}

function same(a: string, b: string): boolean {
  const x = createHash("sha256").update(a).digest();
  const y = createHash("sha256").update(b).digest();
  return timingSafeEqual(x, y);
}

function header(req: http.IncomingMessage, name: string): string | undefined {
  const v = req.headers[name];
  return Array.isArray(v) ? v[0] : v;
}

export const CSRF_PROTOCOL_PREFIX = "den.csrf.";
function csrfFromProtocols(req: http.IncomingMessage): string | undefined {
  const raw = req.headers["sec-websocket-protocol"];
  const all = (Array.isArray(raw) ? raw.join(",") : (raw ?? ""))
    .split(",")
    .map((s) => s.trim());
  const p = all.find((s) => s.startsWith(CSRF_PROTOCOL_PREFIX));
  return p ? p.slice(CSRF_PROTOCOL_PREFIX.length) : undefined;
}

export function isUpgrade(req: http.IncomingMessage): boolean {
  return header(req, "upgrade") !== undefined;
}

export function isLoopbackAddress(addr: string | undefined): boolean {
  if (!addr) return false;
  const a = addr.toLowerCase().replace(/^::ffff:/, "");
  if (a === "::1") return true;
  return net.isIPv4(a) && a.startsWith("127.");
}

export function isDockerRangeAddress(addr: string | undefined): boolean {
  const a = String(addr ?? "")
    .toLowerCase()
    .replace(/^::ffff:/, "");
  if (!net.isIPv4(a)) return false;
  const [x, y, z] = a.split(".").map(Number);
  return (
    (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168 && z === 65)
  );
}

let EDGE_ADDRESSES: ReadonlySet<string> | null = null;

export function setEdgeAddresses(addrs: readonly string[] | null): void {
  EDGE_ADDRESSES = addrs?.length ? new Set(addrs.map(normAddress)) : null;
}

export function isEdgePeer(
  addr: string | undefined,
  edge: ReadonlySet<string> | null = EDGE_ADDRESSES,
): boolean {
  if (isLoopbackAddress(addr)) return true;
  if (!addr || !edge) return false;
  return edge.has(normAddress(addr));
}

function normAddress(a: string): string {
  return a
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/%.*$/, "")
    .replace(/^::ffff:(?=\d+\.)/, "");
}

export interface LocalNet {
  own: readonly string[];
  bridges: readonly { address: string; netmask: string }[];
}

const BRIDGE_IFACE =
  /^(docker\d*|br-|bridge\d+|vmnet|virbr|veth|cni|podman|vboxnet)/;

export function localNet(
  ifaces: ReturnType<typeof os.networkInterfaces> = os.networkInterfaces(),
): LocalNet {
  const own: string[] = [];
  const bridges: { address: string; netmask: string }[] = [];
  for (const [name, list] of Object.entries(ifaces))
    for (const a of list ?? []) {
      own.push(normAddress(a.address));
      if (a.family === "IPv4" && BRIDGE_IFACE.test(name))
        bridges.push({ address: a.address, netmask: a.netmask });
    }
  return { own: [...new Set(own)], bridges };
}

function ipv4(a: string): number {
  return a.split(".").reduce((n, o) => n * 256 + Number(o), 0);
}
function inSubnet(a: string, net4: { address: string; netmask: string }) {
  if (!net.isIPv4(a) || !net.isIPv4(net4.address)) return false;
  const m = ipv4(net4.netmask);
  const lo = (x: number) => x - (x % (2 ** 32 - m));
  return m > 0 && lo(ipv4(a)) === lo(ipv4(net4.address));
}

function forwardedEntry(entry: string | undefined): string | undefined {
  let a = entry?.trim();
  if (!a) return undefined;
  const b = /^\[([^\]]+)\](?::\d+)?$/.exec(a);
  if (b) a = b[1];
  else if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(a)) a = a.replace(/:\d+$/, "");
  a = normAddress(a);
  return net.isIP(a) ? a : undefined;
}

export function forwardedClient(xff: string | undefined): string | undefined {
  const all = xff?.split(",") ?? [];
  return forwardedEntry(all[all.length - 1]);
}

export type EdgeClient = "local" | "unattested" | "foreign";

export function edgeClient(
  xff: string | undefined,
  local: LocalNet = { own: [], bridges: [] },
): EdgeClient {
  const c = forwardedClient(xff);
  if (!c) return "unattested";
  if (isLoopbackAddress(c)) return "local";
  if (isDockerRangeAddress(c) || local.bridges.some((b) => inSubnet(c, b)))
    return "unattested";
  if (net.isIPv4(c) && c.startsWith("0.")) return "unattested";
  return local.own.includes(c) ? "local" : "foreign";
}

export function requestIsHttps(
  req: http.IncomingMessage,
  via: Via | null,
  proved = false,
): boolean {
  if ((req.socket as { encrypted?: boolean } | undefined)?.encrypted)
    return true;
  if (!proved || via !== "edge" || !isEdgePeer(req.socket?.remoteAddress))
    return false;
  const xfp = header(req, "x-forwarded-proto")
    ?.split(",")[0]
    .trim()
    .toLowerCase();
  return xfp === "https" || xfp === "wss";
}

export function unmanagedEdgeHttps(
  req: http.IncomingMessage,
  edge: {
    hosts: readonly string[];
    fromEdge: (req: http.IncomingMessage) => boolean;
  } | null,
): boolean {
  if (!edge || !edge.fromEdge(req)) return false;
  const h = parseHostHeader(header(req, "host") ?? "");
  if (!h || !edge.hosts.includes(h.name)) return false;
  return requestIsHttps(req, "edge", true);
}

export function isLoopbackBind(host: string): boolean {
  const h = host
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  return h === "localhost" || isLoopbackAddress(h);
}

export function bindRefusal(
  bind: string,
  opts: { allowPlainHttpRemote: boolean; fronted: boolean },
): string | null {
  if (isLoopbackBind(bind) || opts.allowPlainHttpRemote) return null;
  if (opts.fronted && isDockerBridgeAddress(bind)) return null;
  return (
    `Refusing to listen on ${bind}: it is reachable beyond this machine, ` +
    "and this server's own port answers plain HTTP there, so a session " +
    "cookie would cross the network in clear text, even with the edge in " +
    "front. The edge reaches Den on loopback (or, on Linux, on the Docker " +
    "bridge address: DEN_BIND_HOST=172.17.0.1). To accept plain HTTP from " +
    "other machines, set web.allow_plain_http_remote: true in " +
    "config/local/user.yml (this machine's file; the distribution config's " +
    "is ignored)."
  );
}

export type SigninScope = "terminal" | "agents" | "den";

export function signinMessage(
  scope: SigninScope,
  cli: string,
  title: string,
): string {
  const what =
    scope === "terminal"
      ? "use the terminal"
      : scope === "agents"
        ? "start agents"
        : `use ${title}`;
  return `Sign in to ${what}: run \`${cli} web login\` and open the link.`;
}

export function checkRequest(
  req: http.IncomingMessage,
  ctx: GuardContext,
  cli = "den",
  title = "Den",
): GuardResult {
  const named = hostAllowed(header(req, "host"), ctx);
  const via =
    named === "edge" && ctx.peerIsEdge && !ctx.peerIsEdge(req) ? null : named;
  if (!via)
    return {
      ok: false,
      status: 421,
      code: "misdirected",
      error:
        "This server answers only to its own host names (localhost, " +
        "127.0.0.1, [::1] with its port, or its edge hostname).",
    };
  if (via === "edge" && ctx.edgeStarting?.())
    return {
      ok: false,
      status: 503,
      code: "edge_starting",
      error: `${title} is starting. Try again in a moment.`,
      via,
    };
  if (header(req, "x-den-embed-key") !== undefined) {
    const p = new URL(req.url ?? "/", "http://localhost").pathname;
    if (!EMBED_KEY_ROUTES.some((r) => pathMatches(r, p)))
      return {
        ok: false,
        status: 403,
        code: "embed_key_scope",
        error:
          "An embed key reaches only its agent's embed routes (say and state). Nothing ran.",
      };
  }
  const peerLoopback = ctx.peerIsLoopback ? ctx.peerIsLoopback(req) : true;
  const xff = header(req, "x-forwarded-for");
  const proved = via === "edge" && !!ctx.edgeProved?.(req);
  const who = proved ? edgeClient(xff, ctx.localNet?.()) : null;
  const beyond =
    via === "edge"
      ? !proved ||
        !!ctx.exposed ||
        who === "foreign" ||
        (who === "unattested" && ctx.edgeUnattested !== "local")
      : via !== "loopback" || !peerLoopback;
  const client =
    via === "edge"
      ? who === "local" || who === "foreign"
        ? forwardedClient(xff)
        : undefined
      : (req.socket?.remoteAddress ?? undefined);

  let principal: Principal | null = null;
  const auth = header(req, "authorization");
  const bearer = auth ? /^Bearer\s+(\S+)\s*$/i.exec(auth) : null;
  if (bearer?.[1].startsWith(RUNNER_TOKEN_PREFIX)) {
    const p = new URL(req.url ?? "/", "http://localhost").pathname;
    if (!RUNNER_ROUTES.includes(p))
      return {
        ok: false,
        status: 403,
        code: "runner_scope",
        error:
          "A runner token reaches only the gate-slot ask, renew and release routes. Nothing ran.",
      };
    const r = ctx.verifyRunner?.(bearer[1]) ?? null;
    if (r === "revoked")
      return {
        ok: false,
        status: 401,
        code: "token_revoked",
        error: "This runner token was revoked. Ask the person for a new one.",
      };
    if (!r)
      return {
        ok: false,
        status: 401,
        code: "unauthorized",
        error: "This runner token is not valid here.",
      };
    principal = { kind: "gate-runner", id: r.id, name: r.name };
  } else if (bearer) {
    const proved = ctx.verifyBearer(bearer[1], req);
    if (proved === "elsewhere")
      return {
        ok: false,
        status: 403,
        code: "agent_token_elsewhere",
        error:
          `This agent token works only from its own agent's processes, and ${title} couldn't tell this call came from one of them. Nothing ran. If it came from this agent's own tools, try the call again (a busy machine can cause this); if it keeps happening, run \`${cli} doctor\` and restart the agent from Agents.`,
      };
    if (proved === "revoked")
      return {
        ok: false,
        status: 401,
        code: "token_revoked",
        error:
          "This agent's token was revoked (`web logout --all`): restart or resume the agent to get a new one.",
      };
    if (!proved)
      return {
        ok: false,
        status: 401,
        code: "unauthorized",
        error: bearer[1].startsWith("den_at_")
          ? "This agent token is not valid here: its agent was stopped or resumed, or its session ended."
          : `The bearer token is not valid here; \`${cli} web token --print\` prints the current one.`,
      };
    principal =
      typeof proved === "string" ? { kind: "person", actor: proved } : proved;
  }
  if (header(req, TEST_PERSON_HEADER) !== undefined) {
    if (principal?.kind !== "person" || beyond)
      return {
        ok: false,
        status: 403,
        code: "test_person_refused",
        error: testPersonCredentialRefusal(),
      };
    if (!ctx.testBed?.())
      return {
        ok: false,
        status: 403,
        code: "not_test_bed",
        error: notTestBedRefusal(),
        principal,
      };
    principal = { ...principal, testPerson: true };
  }
  const namedOnly = ctx.loopbackSessions?.() === false;
  const found = principal ? null : (ctx.session?.(req, via) ?? null);
  const loopView = via === "loopback" && found?.via === "agent-view";
  const session =
    namedOnly && (via === "loopback" || !found?.secure) && !loopView
      ? null
      : found;

  const method = (req.method ?? "GET").toUpperCase();
  const reqUrl = new URL(req.url ?? "/", "http://localhost");
  const pathname = reqUrl.pathname;
  const ending =
    !session && found && method === "POST" && pathname === SIGNOUT
      ? found
      : null;
  const cls: RouteClass =
    routeClass(method, pathname) ??
    (changes(method) || isUpgrade(req) ? "mutating" : "readonly");

  if (principal?.kind === "agent") {
    const refused = agentRefusal(
      principal,
      method,
      pathname,
      cls,
      reqUrl.searchParams,
    );
    if (refused)
      return {
        ok: false,
        status: 403,
        code: "agent_forbidden",
        error: refused,
        principal,
      };
  }

  const signinFree = SIGNIN_FREE.some((r) => pathMatches(r, pathname));
  const needsSignin = cls !== "readonly" || changes(method) || isUpgrade(req);
  if (
    !principal &&
    !session &&
    !ending &&
    !signinFree &&
    (beyond || needsSignin)
  ) {
    const scope: SigninScope = "den";
    return {
      ok: false,
      status: 401,
      code: "signin_required",
      error: signinMessage(scope, cli, title),
      scope,
      via,
      beyond,
    };
  }
  const ok = (p: Principal | null): GuardResult => ({
    ok: true,
    principal: p,
    via,
    beyond,
    edgeLocal: proved && who === "local",
    session,
    ...(client ? { client: normAddress(client) } : {}),
  });
  const browser: Principal | null = session
    ? {
        kind: "person-browser",
        session: session.key,
        ...(session.via === "fixture" ? { fixture: true as const } : {}),
        ...(session.via === "agent-view" && session.agent
          ? {
              view: {
                agent: session.agent,
                workspace: session.agentWorkspace ?? "",
              },
            }
          : {}),
      }
    : null;

  if (!changes(method) && !isUpgrade(req)) {
    if (isMutatingGet(method, pathname)) {
      const refused = mutatingGetRefusal(req, ctx, pathname, principal, cli);
      if (refused) return refused;
    }
    return ok(principal ?? browser);
  }

  const origin = header(req, "origin");
  if (origin === undefined) {
    if (principal) return ok(principal);
    if (
      pathname === "/api/embed/say" &&
      (header(req, "x-den-embed-key") ?? "").startsWith("den_sk_")
    )
      return ok(null);
    return {
      ok: false,
      status: 403,
      code: "origin_rejected",
      error:
        "A request that changes something needs an Origin from this server, " +
        `or \`Authorization: Bearer <token>\` (run \`${cli} web token --print\` in your own terminal for it).`,
    };
  }
  if (!originAllowed(origin, ctx))
    return {
      ok: false,
      status: 403,
      code: "origin_rejected",
      error: "Requests from another site can't change anything here.",
    };
  if (principal) return ok(principal);
  if (!session && SIGNIN_CSRF_FREE.some((r) => pathMatches(r, pathname)))
    return ok(null);
  if (
    method === "DELETE" &&
    SIGNIN_ID_DELETES.some((r) => pathMatches(r, pathname))
  )
    return ok(null);
  if (
    method === "POST" &&
    SIGNIN_ID_BEACONS.some((r) => pathMatches(r, pathname))
  )
    return ok(null);
  const csrf =
    header(req, CSRF_HEADER) ??
    (isUpgrade(req) ? csrfFromProtocols(req) : undefined);
  if (ending && csrf && same(csrf, ending.csrf))
    return {
      ok: true,
      principal: null,
      via,
      beyond,
      edgeLocal: proved && who === "local",
      session: null,
      ending,
      ...(client ? { client: normAddress(client) } : {}),
    };
  if (!csrf || !session || !same(csrf, session.csrf))
    return {
      ok: false,
      status: 403,
      code: "csrf",
      error:
        "The request is missing this page's CSRF token; reload the page and try again.",
    };
  return ok(browser ?? { kind: "person-browser" });
}

const SIGNOUT = "/api/session/logout";

export const AGENT_FORBIDDEN: readonly string[] = [
  "/api/web/*",
  "/api/github/*",
  "/api/signin/*",
  "/auth",
  "/signin",
  "/api/session/logout",
  "/api/workspaces/:ws/agents/:id/clear-helpers",
  "/api/workspaces/:ws/agents/:id/compacting-clear",
  "/api/workspaces/:ws/agents/:id/link",
  "/api/workspaces/:ws/agents/:id/move",
  "/api/workspaces/:ws/agents/:id/folder",
];

export const AGENT_READ_ONLY: readonly string[] = [
  "/api/sudo-password",
  "/api/sudo-password/*",
  "/api/local-dev",
];

export const AGENT_PERSON_WRITES: readonly string[] = [
  "/api/approvals/:id/decide",
  "/api/verify/schedules/allow",
  "/api/verify/schedules/run",
  "/api/verify/schedules/revoke",
  "/api/verify/import",
  "/api/verify/remove",
  "/api/coach/run",
  "/api/coach/dismiss",
  "/api/coach/undismiss",
  "/api/coach/apply",
  "/api/settings",
  "/api/settings/undo",
  "/api/scope",
  "/api/web-url",
  "/api/web-url/adopt",
  "/api/keep-running-after-logout",
  "/api/agents/signin-token",
  "/api/agents/accounts",
  "/api/agents/accounts/token",
  "/api/agents/accounts/order",
  "/api/agents/accounts/remove",
  "/api/release/config",
  "/api/release/deploy",
  "/api/personas",
  "/api/personas/:id",
  "/api/report/send",
  "/api/report/drafts/:id",
  "/api/report/github-send",
  "/api/editor/open",
  "/api/terminal/open",
  "/api/workspaces",
  "/api/workspaces/rename",
  "/api/workspaces/create",
  "/api/workspaces/seed",
  "/api/workspaces/settings",
  "/api/workspaces/services",
  "/api/workspaces/services/mode",
  "/api/workspaces/services/autostart",
  "/api/workspaces/:ws/hub-project",
  "/api/workspaces/:ws/hub-rename",
  "/api/workspaces/:ws/hub-create",
  "/api/workspaces/:ws/agents/:id/stop",
  "/api/workspaces/:ws/agents/:id/name",
  "/api/workspaces/:ws/agents/:id/remove",
  "/api/workspaces/:ws/agents/:id/keep",
  "/api/workspaces/:ws/agents/:id/settings",
  "/api/workspaces/:ws/agents/:id/mode",
  "/api/workspaces/:ws/agent-modes",
  "/api/workspaces/:ws/mcp-servers/:name",
  "/api/workspaces/:ws/event-feeds",
  "/api/workspaces/:ws/event-feeds/:name",
  "/api/workspaces/:ws/agents/:id/say",
  "/api/workspaces/:ws/agents/:id/order",
  "/api/embed/keys",
  "/api/embed/app-keys",
  "/api/agents/clear-stopped",
  "/api/agents/restore",
  "/api/agents/rotation",
  "/api/server-agent/runtime",
  "/api/server-agent/model",
  "/api/notifications/read",
  "/api/notifications/clear",
  "/api/notifications/mute",
  "/api/notifications/looking",
  "/api/alerts/subscribe",
  "/api/alerts/unsubscribe",
  "/api/alerts/test",
  "/api/alerts/forget",
  "/api/alerts/presence",
  "/api/alerts/ack",
  "/api/hub/connect",
  "/api/hub/disconnect",
  "/api/hub/sync",
  "/api/hub/link-suggestions",
  "/api/hub/connect-review",
  "/api/hub/names-check",
  "/api/gate-slots/end",
  "/api/gate-slots/ask",
  "/api/gate-slots/renew",
  "/api/gate-slots/release",
  "/api/gate-slots/runners/revoke",
  "/api/gate-slots/boxes",
  "/api/gate-slots/boxes/remove",
  "/api/gate-slots/boxes/enable",
  "/api/gate-slots/runner-entries",
  "/api/gate-slots/runner-entries/remove",
];

export const AGENT_PERSON_RUNS: readonly string[] = [
  "/api/aws/login",
  "/api/workspace/exec",
  "/api/report/mine",
];

const SESSION_ROUTE = /^\/api\/sessions\/([^/]+)(?:\/|$)/;

export function agentRefusal(
  p: AgentPrincipal,
  method: string,
  pathname: string,
  cls: RouteClass,
  search?: URLSearchParams,
  mode: () => InstallMode = installModeNow,
): string | null {
  if (pathname === "/api/service/exec") {
    const cmd = search?.get("cmd") ?? "";
    const env = search?.get("env") ?? "local";
    if (!(LIFECYCLE_CMDS as readonly string[]).includes(cmd))
      return `${p.actor} can run ${LIFECYCLE_CMDS.join(", ")} only, not "${cmd}".`;
    if (env !== "local")
      return `${p.actor} can run a service on local only, not on ${env}.`;
  }
  if (pathMatches("/api/workspaces/:ws/agents/:id/clear-helpers", pathname))
    return `${p.actor} can't use ${pathname}: clearing an agent's helpers is a person's.`;
  if (
    AGENT_FORBIDDEN.some((r) => pathMatches(r, pathname)) ||
    (method !== "GET" &&
      method !== "HEAD" &&
      AGENT_READ_ONLY.some((r) => pathMatches(r, pathname)))
  )
    return `${p.actor} can't use ${pathname}: signing in, web.secret and the admin password are a person's.`;
  if (
    AGENT_PERSON_RUNS.some((r) => pathMatches(r, pathname)) ||
    (method !== "GET" &&
      method !== "HEAD" &&
      AGENT_PERSON_WRITES.some((r) => pathMatches(r, pathname)))
  )
    return `${p.actor} can't change ${pathname}: that is a person's to do. An agent asks for it through an approval.`;
  const m =
    pathname === "/api/sessions/helpers" ? null : SESSION_ROUTE.exec(pathname);
  if (m) {
    let id = m[1];
    try {
      id = decodeURIComponent(id);
    } catch {
      /* empty */
    }
    if (id === p.session.id || id === p.session.name) return null;
    return `${p.actor} can use its own session only, not ${id}.`;
  }
  const target = method === "POST" ? agentResumeTarget(pathname) : null;
  if (target)
    return (
      agentResumeRefusal(p, target.ws, target.id, mcpActions()) ??
      workspaceRefusal(p, method, pathname, cls, search, mode)
    );
  const imp = agentImportTarget(pathname);
  if (imp)
    return (
      (imp.imports ? `${p.actor}: ${AGENT_IMPORT_HELD}.` : null) ??
      agentImportRefusal(p, imp.ws, mcpActions()) ??
      workspaceRefusal(p, method, pathname, cls, search, mode)
    );
  if (cls === "shell-grade")
    return `${p.actor} can't ${method === "GET" ? "open" : "use"} ${pathname}: starting or resuming an agent, and the browser sessions, are a person's.`;
  return workspaceRefusal(p, method, pathname, cls, search, mode);
}

function mcpActions(): readonly string[] {
  try {
    return readMcpConfig().actions;
  } catch {
    return [];
  }
}

const LITERAL_PATHS = new Set(
  ROUTES.filter((r) => !/[:*]/.test(r.path)).map((r) => r.path),
);
const PROJECT_SEGMENTS = [":ws", ":project"];
const WS_ROUTES = ROUTES.flatMap((r) => {
  const at = r.path
    .split("/")
    .findIndex((seg) => PROJECT_SEGMENTS.includes(seg));
  return at < 0 ? [] : [{ path: r.path, at }];
});

export function routeWorkspace(pathname: string): string | null {
  if (LITERAL_PATHS.has(pathname)) return null;
  const hit = WS_ROUTES.find((r) => pathMatches(r.path, pathname));
  if (!hit) return null;
  const seg = pathname.split("/")[hit.at] ?? "";
  try {
    return decodeURIComponent(seg);
  } catch {
    return seg;
  }
}

export function requestWorkspaces(
  pathname: string,
  search?: URLSearchParams,
): string[] {
  const out: string[] = [];
  const inPath = routeWorkspace(pathname);
  if (inPath !== null) out.push(inPath);
  for (const k of ["ws", "workspace"])
    for (const v of search?.getAll(k) ?? []) if (v) out.push(v);
  return out;
}

function readsOnly(method: string, cls: RouteClass): boolean {
  return (method === "GET" || method === "HEAD") && cls === "readonly";
}

export const STRICT_PERSON_READS: readonly string[] = [
  "/api/server-log",
  "/api/approvals",
  "/api/alerts",
  "/api/alerts/devices",
  "/api/alerts/stream",
  "/api/report/diagnostics",
  "/api/report/drafts",
  "/api/report/drafts/:id",
  "/api/report/shots/:id",
  "/api/report/shot-share",
  "/api/report/github-send/:id",
  "/api/perf-report/current",
  "/api/health/stream",
  "/api/service/daemons",
  "/api/catalog",
  "/api/release/config",
  "/api/release/branches",
  "/api/release/deploy/active",
  "/api/release/deploy",
  "/api/runs/last",
  "/api/workspaces/cleanup-preview",
  "/api/personas",
  "/api/personas/:id",
  "/api/verify/overview",
  "/api/verify/runs/:id",
  "/api/verify/runs/:id/report",
  "/api/verify/schedules",
  "/api/embed/app-keys",
  "/api/hub/github",
  "/api/hub/link-suggestions",
  "/api/hub/groups",
  "/api/hub/connect-review",
  "/api/hub/names-check",
  "/api/gate-slots/runners",
  "/api/gate-slots/runner-entries",
];

function workspaceRefusal(
  p: AgentPrincipal,
  method: string,
  pathname: string,
  cls: RouteClass,
  search: URLSearchParams | undefined,
  mode: () => InstallMode,
): string | null {
  if (
    (method === "GET" || method === "HEAD") &&
    STRICT_PERSON_READS.some((r) => pathMatches(r, pathname)) &&
    !isServerScope(p.workspace) &&
    mode() === "strict"
  )
    return `${p.actor} can't read this on a strict install: it is the person's own, across every project.`;
  const outside = requestWorkspaces(pathname, search).find(
    (ws) => !scopeReaches(p, ws),
  );
  if (outside === undefined) return null;
  if (readsOnly(method, cls) && mode() !== "strict") return null;
  return `${p.actor} can reach ${scopeWords(p)} only, not "${printableName(outside)}". A person adds the project to agents.<id>.grants in user.yml to widen it.`;
}

function printableName(v: string): string {
  return v.replace(/[^\x20-\x7e]/g, "?").slice(0, 80);
}

export function agentFocusRefusal(
  req: http.IncomingMessage,
  focused: string | null | undefined,
  what: string,
): string | null {
  const p = agentPrincipalOf(req);
  if (!p || !focused || scopeReaches(p, focused)) return null;
  return `${p.actor} can reach ${scopeWords(p)} only, not "${printableName(focused)}" (the focused project ${what}).`;
}

export const FOCUSED_READS: Readonly<Record<string, "named" | "focused">> = {
  "/api/workspaces/available-repos": "named",
  "/api/workspaces/settings": "named",
  "/api/workspaces/deps-check": "named",
  "/api/test-sources": "focused",
};

export function agentFocusedReadRefusal(
  req: http.IncomingMessage,
  pathname: string,
  search: URLSearchParams,
  focused: string | null | undefined,
  mode: () => InstallMode = installModeNow,
): string | null {
  const method = (req.method ?? "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") return null;
  const reads = Object.hasOwn(FOCUSED_READS, pathname)
    ? FOCUSED_READS[pathname]
    : undefined;
  if (!reads || (reads === "named" && search.get("workspace"))) return null;
  if (mode() !== "strict") return null;
  return agentFocusRefusal(req, focused, "this reads");
}

export function agentFocusMoved(
  req: http.IncomingMessage,
  checked: string | null | undefined,
  now: string | null | undefined,
): string | null {
  if (!agentPrincipalOf(req) || (checked ?? null) === (now ?? null))
    return null;
  return "the focused project changed after the check: start it again";
}

export function agentRowFilter(
  req: http.IncomingMessage,
  mode: () => InstallMode = installModeNow,
): ((ws: string) => boolean) | null {
  const p = agentPrincipalOf(req);
  if (!p || mode() !== "strict") return null;
  return (ws) => scopeReaches(p, ws);
}

function mutatingGetRefusal(
  req: http.IncomingMessage,
  ctx: GuardContext,
  pathname: string,
  principal: Principal | null,
  cli: string,
): Extract<GuardResult, { ok: false }> | null {
  const site = header(req, "sec-fetch-site");
  const origin = header(req, "origin");
  if (site !== undefined && site !== "same-origin" && site !== "none")
    return {
      ok: false,
      status: 403,
      code: "cross_site",
      error: "Another site can't start or change anything here.",
    };
  if (origin !== undefined && !originAllowed(origin, ctx))
    return {
      ok: false,
      status: 403,
      code: "origin_rejected",
      error: "Requests from another site can't start or change anything here.",
    };
  if (
    site === undefined &&
    origin === undefined &&
    !principal &&
    !SIGNIN_GETS.some((r) => pathMatches(r, pathname))
  )
    return {
      ok: false,
      status: 403,
      code: "origin_rejected",
      error:
        "This request runs something: it needs this server's own page, or " +
        `\`Authorization: Bearer <token>\` (run \`${cli} web token --print\` in your own terminal for it).`,
    };
  return null;
}

export function sessionRequestAllowed(
  req: http.IncomingMessage,
  ctx: Pick<GuardContext, "port" | "loopbackNames" | "edgeHosts" | "lanHosts">,
): boolean {
  const origin = header(req, "origin");
  if (origin !== undefined && !originAllowed(origin, ctx)) return false;
  const site = header(req, "sec-fetch-site");
  return site === undefined || site === "same-origin" || site === "none";
}

const PRINCIPALS = new WeakMap<http.IncomingMessage, Principal>();

const OPERATOR_ACTS = new WeakMap<http.IncomingMessage, OperatorAct>();

export function setPrincipal(
  req: http.IncomingMessage,
  p: Principal | null,
): void {
  if (p) PRINCIPALS.set(req, p);
}

export function storedPrincipal(req: http.IncomingMessage): Principal | null {
  return PRINCIPALS.get(req) ?? null;
}

export function runnerPrincipalOf(
  req: http.IncomingMessage,
): RunnerPrincipal | null {
  const p = PRINCIPALS.get(req);
  return p?.kind === "gate-runner" ? p : null;
}

export function agentPrincipalOf(
  req: http.IncomingMessage,
): AgentPrincipal | null {
  const p = PRINCIPALS.get(req);
  if (p?.kind === "agent") return p;
  if (p?.kind === "person-browser" && p.view) return viewAgent(p.view);
  return null;
}

export function viewAgent(v: {
  agent: string;
  workspace: string;
}): AgentPrincipal {
  return {
    kind: "agent",
    actor: v.agent as `agent:${string}`,
    workspace: v.workspace,
    grants: [],
    session: { name: "" },
  };
}

export function principalOf(req: http.IncomingMessage): string | undefined {
  const p = PRINCIPALS.get(req);
  if (p?.kind === "person" || p?.kind === "agent") return p.actor;
  if (p?.kind === "person-browser" && p.session && p.fixture)
    return OPERATOR_ACTS.has(req) ? OPERATOR_PRINCIPAL : FIXTURE_PRINCIPAL;
  if (p?.kind === "person-browser" && p.session && p.view) return p.view.agent;
  if (p?.kind === "person-browser" && p.session) return `person:${osUser()}`;
  return undefined;
}

export function auditActorOf(req: http.IncomingMessage): Actor {
  const claimed = actorFromHeaders(req.headers);
  const p = PRINCIPALS.get(req);
  if (p?.kind === "person-browser" && p.view)
    return {
      kind: "agent",
      client: AGENT_VIEW_CLIENT,
      clientVersion: "-",
      mcpPid: null,
      session: "",
      agent: p.view.agent as `agent:${string}`,
      workspace: p.view.workspace,
    };
  const agent = agentPrincipalOf(req);
  if (agent) {
    const actor: AgentActor = {
      kind: "agent",
      client: claimed?.client ?? "unknown",
      clientVersion: claimed?.clientVersion ?? "unknown",
      mcpPid: claimed?.mcpPid ?? null,
      session: claimed?.session ?? "",
      agent: agent.actor,
      workspace: agent.workspace,
    };
    return actor;
  }
  if (p?.kind === "person-browser" && p.fixture)
    return {
      kind: "agent",
      client: OPERATOR_ACTS.has(req) ? OPERATOR_PRINCIPAL : FIXTURE_PRINCIPAL,
      clientVersion: "-",
      mcpPid: null,
      session: "",
      unverified: true,
    };
  return claimed ? { ...claimed, unverified: true } : null;
}

export function notAPersonOf(req: http.IncomingMessage): boolean {
  return !!agentPrincipalOf(req) || !!auditActorOf(req);
}

export function provenPersonOf(req: http.IncomingMessage): boolean {
  if (notAPersonOf(req)) return false;
  const p = PRINCIPALS.get(req);
  if (p?.kind === "person") return true;
  return p?.kind === "person-browser" && !p.view && !p.fixture;
}

export function testPersonOf(req: http.IncomingMessage): boolean {
  const p = PRINCIPALS.get(req);
  return p?.kind === "person" && p.testPerson === true;
}

export function fixturePersonOf(req: http.IncomingMessage): boolean {
  const p = PRINCIPALS.get(req);
  return (
    p?.kind === "person-browser" &&
    p.fixture === true &&
    !actorFromHeaders(req.headers)
  );
}

export function markOperatorAct(
  req: http.IncomingMessage,
  act: OperatorAct,
): void {
  const p = PRINCIPALS.get(req);
  if (p?.kind === "person-browser" && p.fixture) OPERATOR_ACTS.set(req, act);
}

export function operatorActOf(req: http.IncomingMessage): OperatorAct | null {
  return OPERATOR_ACTS.get(req) ?? null;
}

export function personOrOperator(
  req: http.IncomingMessage,
  act: OperatorAct,
): boolean {
  if (!notAPersonOf(req)) return true;
  return !agentPrincipalOf(req) && OPERATOR_ACTS.get(req) === act;
}
