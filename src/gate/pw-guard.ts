import dns from "dns";

export function isLoopbackHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  return (
    h === "localhost" ||
    h.endsWith(".localhost") ||
    h === "::1" ||
    /^127(?:\.\d{1,3}){3}$/.test(h)
  );
}

const ANY_PORT = /^([a-z][a-z0-9+.-]*:\/\/[^/:@]+):\*(\/.*)?$/i;

export function checkBaseUrl(raw: string): string | null {
  const any = ANY_PORT.exec(raw);
  let u: URL;
  try {
    u = new URL(any ? any[1]! + (any[2] ?? "") : raw);
  } catch {
    return `${raw} is not an address`;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:")
    return `${raw}: a base URL is http or https`;
  if (!isLoopbackHost(u.hostname))
    return `${raw}: a box run's base URL is loopback (localhost, *.localhost or 127.0.0.1)`;
  if (any) return null;
  if (!u.port || u.port === "80" || u.port === "443")
    return `${raw}: give an explicit port other than 80 or 443, or * for any other port (this machine's live services may be there)`;
  return null;
}

export function allowOf(raw: string): string {
  const any = ANY_PORT.exec(raw);
  if (any) return `${new URL(any[1]!).hostname.toLowerCase()}:*`;
  const u = new URL(raw);
  return `${u.hostname.toLowerCase()}:${u.port}`;
}

export function allowOfHub(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password) return null;
  const host = u.hostname.toLowerCase();
  return u.port ? `${host}:${u.port}` : `https://${host}`;
}

export function allowFromEnv(env: NodeJS.ProcessEnv): string[] {
  return (env.DEN_GATE_ALLOW ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

const HARMLESS = new Set(["about:", "data:"]);

export function allowedUrl(
  raw: string,
  allow: string[],
  ownPorts?: { has(port: number): boolean },
): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (HARMLESS.has(u.protocol)) return true;
  if (u.protocol === "blob:") return allowedUrl(u.pathname, allow, ownPorts);
  if (!["http:", "https:", "ws:", "wss:"].includes(u.protocol)) return false;
  if (u.username || u.password) return false;
  if (
    !u.port &&
    (u.protocol === "https:" || u.protocol === "wss:") &&
    allow.includes(`https://${u.hostname.toLowerCase()}`)
  )
    return true;
  if (!u.port || u.port === "80" || u.port === "443") return false;
  const host = sameHost(u.hostname);
  const own = ownPorts?.has(Number(u.port)) ?? false;
  return allow.some((a) => {
    const at = a.lastIndexOf(":");
    if (at < 0) return false;
    if (sameHost(a.slice(0, at)) !== host) return false;
    const port = a.slice(at + 1);
    return port === u.port || (own && port === "*");
  });
}

function sameHost(host: string): string {
  const h = host.toLowerCase();
  return h === "127.0.0.1" || isLocalName(h) ? "127.0.0.1" : h;
}

interface RouteLike {
  request(): { url(): string };
  continue(): Promise<unknown>;
  abort(code?: string): Promise<unknown>;
}
interface WsRouteLike {
  url(): string;
  connectToServer(): unknown;
  close(): unknown;
}
export interface ContextLike {
  route(pattern: string, h: (r: RouteLike) => Promise<void>): Promise<unknown>;
  routeWebSocket?(
    pattern: RegExp,
    h: (ws: WsRouteLike) => Promise<void> | void,
  ): Promise<unknown>;
}

interface Guard {
  allow: string[];
  onBlock: (url: string) => void;
  ownPorts?: { has(port: number): boolean };
}

export const ROUTE_HANDLED = "Route is already handled";

async function continueIfOpen(route: RouteLike): Promise<void> {
  try {
    await route.continue();
  } catch (e) {
    if (!(e instanceof Error) || !e.message.includes(ROUTE_HANDLED)) throw e;
  }
}

async function routeThrough<C extends ContextLike>(
  ctx: C,
  guards: Guard[],
): Promise<C> {
  const refusedBy = (url: string) =>
    guards.filter((g) => !allowedUrl(url, g.allow, g.ownPorts));
  await ctx.route("**/*", async (route) => {
    const url = route.request().url();
    const no = refusedBy(url);
    if (!no.length) {
      await continueIfOpen(route);
      return;
    }
    for (const g of no) g.onBlock(url);
    await route.abort("blockedbyclient");
  });
  if (typeof ctx.routeWebSocket === "function")
    await ctx.routeWebSocket(/.*/, (ws) => {
      const url = ws.url();
      const no = refusedBy(url);
      if (!no.length) {
        ws.connectToServer();
        return;
      }
      for (const g of no) g.onBlock(url);
      ws.close();
    });
  return ctx;
}

export async function guardContext<C extends ContextLike>(
  ctx: C,
  allow: string[],
  onBlock: (url: string) => void = () => {},
  ownPorts?: { has(port: number): boolean },
): Promise<C> {
  return routeThrough(ctx, [{ allow, onBlock, ownPorts }]);
}

const GUARDS = Symbol.for("den.gate.pwGuards");

type GuardableBrowser = {
  newContext(o?: Record<string, unknown>): Promise<ContextLike>;
  newPage?(o?: Record<string, unknown>): Promise<unknown>;
};

export function guardBrowser<B extends GuardableBrowser>(
  browser: B,
  allow: string[],
  onBlock: (url: string) => void = () => {},
  ownPorts?: { has(port: number): boolean },
): B {
  const held = browser as B & { [GUARDS]?: Guard[] };
  const guards = held[GUARDS];
  if (guards) {
    const key = [...allow].sort().join(",");
    const same = guards.some(
      (g) => [...g.allow].sort().join(",") === key && g.onBlock === onBlock,
    );
    if (!same) guards.push({ allow: [...allow], onBlock, ownPorts });
    return browser;
  }
  const list: Guard[] = [{ allow: [...allow], onBlock, ownPorts }];
  Object.defineProperty(held, GUARDS, { value: list });
  const make = browser.newContext.bind(browser);
  browser.newContext = async (o: Record<string, unknown> = {}) =>
    routeThrough(await make({ ...o, serviceWorkers: "block" }), list);
  if (typeof browser.newPage === "function")
    browser.newPage = async (o?: Record<string, unknown>) => {
      const ctx = (await browser.newContext(o)) as ContextLike & {
        newPage(): Promise<{ once?(e: "close", f: () => void): unknown }>;
        close?(): Promise<unknown>;
      };
      const page = await ctx.newPage();
      page.once?.("close", () => void ctx.close?.().catch(() => {}));
      return page;
    };
  return browser;
}

const isLocalName = (h: unknown) => {
  const s = String(h).toLowerCase();
  return s === "localhost" || s.endsWith(".localhost");
};
const V4 = { address: "127.0.0.1", family: 4 } as const;

export function pinLoopbackNames(): () => void {
  const orig = dns.lookup;
  const origP = dns.promises.lookup;
  const refused = () =>
    Object.assign(new Error("localhost names are pinned to 127.0.0.1"), {
      code: "ENOTFOUND",
    });
  const pinned = function (
    host: string,
    opts: unknown,
    cb?: (...a: unknown[]) => void,
  ) {
    if (typeof opts === "function") {
      cb = opts as (...a: unknown[]) => void;
      opts = {};
    }
    if (!isLocalName(host))
      return (orig as (...a: unknown[]) => unknown).call(dns, host, opts, cb);
    const o =
      typeof opts === "number"
        ? { family: opts }
        : ((opts ?? {}) as { family?: number; all?: boolean });
    if (o.family === 6) return process.nextTick(cb!, refused());
    return o.all
      ? process.nextTick(cb!, null, [V4])
      : process.nextTick(cb!, null, V4.address, V4.family);
  };
  (dns as { lookup: unknown }).lookup = pinned;
  (dns.promises as { lookup: unknown }).lookup = async (
    host: string,
    opts?: { family?: number; all?: boolean } | number,
  ) => {
    if (!isLocalName(host))
      return (origP as (...a: unknown[]) => unknown).call(
        dns.promises,
        host,
        opts,
      );
    const o = typeof opts === "number" ? { family: opts } : (opts ?? {});
    if (o.family === 6) throw refused();
    return o.all ? [V4] : { ...V4 };
  };
  return () => {
    (dns as { lookup: unknown }).lookup = orig;
    (dns.promises as { lookup: unknown }).lookup = origP;
  };
}

export const PW_EXPOSE_ENV = "DEN_PW_EXPOSE";

export function connectOptions<O extends { exposeNetwork?: string }>(
  env: NodeJS.ProcessEnv,
  o?: O,
): O & { exposeNetwork?: string } {
  const out = { ...(o ?? {}) } as O & { exposeNetwork?: string };
  const want = env[PW_EXPOSE_ENV]?.trim();
  if (out.exposeNetwork === undefined && want) out.exposeNetwork = want;
  return out;
}

let warnedExpose = false;

export function warnBoxExpose(
  env: NodeJS.ProcessEnv,
  o: { exposeNetwork?: string } | undefined,
  say: (line: string) => void = (l) => console.error(l),
): boolean {
  const box = env.DEN_GATE_SLOT_BOX?.trim();
  if (!box || box === "local" || warnedExpose) return false;
  const exposed = (o?.exposeNetwork ?? "").split(",").map((x) => x.trim());
  if (exposed.includes("<loopback>") || exposed.includes("*")) return false;
  warnedExpose = true;
  say(
    "box run without exposeNetwork <loopback>: pages on this machine will be refused; pass DEN_PW_EXPOSE to connect()",
  );
  return true;
}

export interface ConnectGuard {
  allow?: string[];
  onBlock?: (url: string) => void;
  ownPorts?: { has(port: number): boolean };
}

export async function connectGuarded<
  O extends { exposeNetwork?: string },
  B extends GuardableBrowser,
>(
  type: { connect(ws: string, o: O): Promise<B> },
  ws: string,
  o?: O,
  env: NodeJS.ProcessEnv = process.env,
  say?: (line: string) => void,
  guard: ConnectGuard = {},
): Promise<B> {
  const opts = connectOptions(env, o);
  warnBoxExpose(env, opts, say);
  const browser = await type.connect(ws, opts);
  if (!opts.exposeNetwork?.trim()) return browser;
  const tell = say ?? ((l: string) => console.error(l));
  try {
    const own = guard.ownPorts ?? (await import("./own-ports.js")).ownPorts();
    return guardBrowser(
      browser,
      guard.allow ?? allowFromEnv(env),
      guard.onBlock ?? ((url) => tell(`pw-guard: refused ${url}`)),
      own,
    );
  } catch (err) {
    await (browser as { close?(): Promise<unknown> }).close?.().catch(() => {});
    throw err;
  }
}
