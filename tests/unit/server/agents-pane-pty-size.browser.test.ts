import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";

let browser: Browser | null = null;
let s: AgentsPageServer;
let latest = "";

async function startSession(id: string): Promise<string> {
  const host = await connectHost(sessionPaths(s.stateDir).socket);
  const info = await host.start({
    name: `acme-north:${id}`,
    cwd: s.wsDir("north"),
    argv: ["sh"],
    env: {},
    cols: 80,
    rows: 24,
  });
  host.close();
  return info.ref.id;
}

async function startScout(id = "scout"): Promise<string> {
  const session = await startSession(id);
  s.seed({
    id,
    persona: "builder",
    runtime: "den-claude",
    workspace: "north",
    session: { backend: "den-pty", id: session },
    sessionName: `acme-north:${id}`,
  });
  return session;
}

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    browser = await launchBrowser(pw.chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
  const [newest] = (await (await fetch(`${s.base}/api/changelog`)).json()) as {
    version: string;
  }[];
  latest = newest?.version ?? "";
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

const seen: string[] = [];
const note = (what: string) => seen.push(`${Date.now()} ${what}`);
const sessionOf = (url: string) =>
  new URL(url).pathname.replace(/^\/api\/sessions\//, "");
const typeOf = (m: string) => {
  try {
    return String((JSON.parse(m) as { type?: unknown }).type);
  } catch {
    return "";
  }
};
const tap = (way: string, url: string, m: string | Buffer) => {
  if (typeof m === "string" && ["size", "resize"].includes(typeOf(m)))
    note(`${way} ${sessionOf(url)} ${m}`);
};

function watchList(p: Page) {
  seen.length = 0;
  const listRead = (url: string) => new URL(url).pathname === "/api/sessions";
  p.on("requestfailed", (r) => {
    if (listRead(r.url())) note("list failed");
  });
  p.on("response", async (r) => {
    if (!listRead(r.url())) return;
    const at = Date.now();
    const body = (await r.json().catch(() => null)) as {
      sessions?: Record<string, unknown>[];
    } | null;
    const rows = (body?.sessions ?? []).map(
      (x) => `${x.id}:${x.kind}:${x.state}:${x.agent ?? ""}`,
    );
    seen.push(`${at} list ${r.status()} ${rows.join(" ")}`);
  });
}

async function openAgentPage(old: string) {
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
  });
  await signIn(ctx, s.stateDir, s.base);
  await ctx.addInitScript((v) => {
    for (const k of ["den-changelog-seen", "acme-changelog-seen"])
      localStorage.setItem(k, v);
  }, latest);
  const p = await ctx.newPage();
  const url = `${s.base}/agents?open=${old}&layout=tabs`;
  return { ctx, p, url };
}

async function exitAgent(p: Page, old: string) {
  note("exit old");
  s.made.at(-1)!.exit(0);
  await p
    .locator(`[data-id="${old}"][data-cols] [data-act="attach"]`)
    .waitFor({ state: "detached", timeout: 15_000 });
}

async function diagnose(p: Page, old: string, next: string) {
  const panes = await p.$$eval("#agr [data-id]", (els) =>
    els.map((e) => ({
      ...(e as HTMLElement).dataset,
      visible: (e as HTMLElement).offsetParent !== null,
    })),
  );
  const held = await p.evaluate(
    `import(performance.getEntriesByType("resource").find((e) => e.name.includes("/agents-core.js?")).name).then((c) => [...c.st.panes].map(([id, x]) => ({ id, agent: x.agent ?? null, agentWs: x.agentWs ?? null })))`,
  );
  const ptys = s.made.map((m) => ({
    cols: m.opts.cols,
    rows: m.opts.rows,
    resizes: m.resizes,
  }));
  console.warn(
    `issue 1641 restart check failed\n${JSON.stringify({ old, next, url: p.url(), held, panes, ptys }, null, 1)}\n${seen.join("\n")}`,
  );
}

const ptyCols = (p: Page, id: string) =>
  p.locator(`[data-id="${id}"][data-cols]`).getAttribute("data-pty-cols");

describe("issue 1641: a pane says its PTY's size only for the session it is on", () => {
  it("after a restart, the pane claims no PTY size until its new session's terminal connects", async () => {
    if (!browser) return;
    const old = await startScout();
    const { ctx, p, url } = await openAgentPage(old);
    const errors: string[] = [];
    p.on("pageerror", (e) => errors.push(e.message));
    watchList(p);
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    const routed: string[] = [];
    await p.routeWebSocket(
      /\/api\/sessions\/[^/?]+\/io(?:\?|$)/,
      async (ws) => {
        routed.push(ws.url());
        note(`route ${sessionOf(ws.url())}`);
        if (!ws.url().includes(encodeURIComponent(old))) await held;
        const server = ws.connectToServer();
        ws.onMessage((m) => {
          tap("page>", ws.url(), m);
          server.send(m);
        });
        server.onMessage((m) => {
          tap("<server", ws.url(), m);
          ws.send(m);
        });
      },
    );
    await p.goto(url);
    await p.locator(`[data-id="${old}"][data-pty-cols]`).waitFor({
      timeout: 20_000,
    });
    await exitAgent(p, old);
    const next = await startScout();
    note(`seeded next ${next}`);
    try {
      await p
        .locator(`[data-id="${next}"][data-cols]`)
        .waitFor({ timeout: 20_000 });
      expect(routed.some((u) => u.includes(encodeURIComponent(next)))).toBe(
        true,
      );
      expect(await ptyCols(p, next)).toBeNull();
      release();
      await p
        .locator(`[data-id="${next}"][data-pty-cols]`)
        .waitFor({ timeout: 20_000 });
    } catch (e) {
      await diagnose(p, old, next);
      throw e;
    }
    expect(errors).toEqual([]);
    await ctx.close();
  }, 120_000);

  it("a pane that never got its row from the list still moves to the restarted agent's session", async () => {
    if (!browser) return;
    const old = await startScout("rover");
    const { ctx, p, url } = await openAgentPage(old);
    watchList(p);
    let restarted = false;
    await p.route(/\/api\/sessions(\?|$)/, (r) =>
      restarted ? r.continue() : r.abort(),
    );
    await p.goto(url);
    await p.locator(`[data-id="${old}"][data-pty-cols]`).waitFor({
      timeout: 20_000,
    });
    await exitAgent(p, old);
    const next = await startScout("rover");
    restarted = true;
    try {
      await p
        .locator(`[data-id="${next}"][data-pty-cols]`)
        .waitFor({ timeout: 20_000 });
    } catch (e) {
      await diagnose(p, old, next);
      throw e;
    }
    expect(new URL(p.url()).searchParams.get("open")).toBe(next);
    await ctx.close();
  }, 120_000);

  it("an ended shell named like an agent keeps its pane when that agent starts", async () => {
    if (!browser) return;
    const shell = await startSession("ranger");
    const { ctx, p } = await openAgentPage(shell);
    await p.goto(`${s.base}/terminals?project=north&layout=tabs&open=${shell}`);
    await p.locator(`[data-id="${shell}"][data-pty-cols]`).waitFor({
      timeout: 20_000,
    });
    await exitAgent(p, shell);
    const agent = await startScout("ranger");
    const listsAgent = () =>
      p.waitForResponse(
        async (r) =>
          new URL(r.url()).pathname === "/api/sessions" &&
          ((await r.json()) as { sessions: { id: string }[] }).sessions.some(
            (x) => x.id === agent,
          ),
        { timeout: 20_000 },
      );
    await listsAgent();
    await listsAgent();
    expect(await p.locator(`[data-id="${shell}"][data-cols]`).count()).toBe(1);
    expect(new URL(p.url()).searchParams.get("open")).toBe(shell);
    await ctx.close();
  }, 120_000);
});
