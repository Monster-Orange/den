import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let browser: Browser | null = null;
const errors: string[] = [];

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser] });
});

async function open(s: AgentsPageServer, at: string): Promise<Page> {
  const [newest] = (await (await fetch(`${s.base}/api/changelog`)).json()) as {
    version: string;
  }[];
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 860 },
    reducedMotion: "reduce",
  });
  await ctx.addInitScript((v) => {
    try {
      for (const k of ["den-changelog-seen", "acme-changelog-seen"])
        localStorage.setItem(k, v);
    } catch (e) {
      void e;
    }
  }, newest?.version ?? "");
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await signInPage(p, s.stateDir, s.base, at);
  return p;
}

const pick = (p: Page, scope: string) =>
  p.evaluate(
    (sc) =>
      (
        window as unknown as {
          denShell?: { api?: (m: string, u: string, b: unknown) => unknown };
        }
      ).denShell?.api?.("POST", "/api/scope", { scope: sc }),
    scope,
  );

const shellPage = (p: Page) =>
  p.locator("#den-shell").getAttribute("data-page");

function withServer(opts: Parameters<typeof startAgentsPageServer>[0]): {
  s: () => AgentsPageServer;
} {
  let s: AgentsPageServer | null = null;
  beforeAll(async () => {
    if (browser) s = await startAgentsPageServer(opts);
  }, 90_000);
  afterAll(async () => {
    await closeBrowserSuite({ servers: [s] });
  });
  return { s: () => s! };
}

describe("a Den that has projects and has never started its own agent", () => {
  const den = withServer({ serverAgent: "never" });

  it("opens on its own agent and starts it, once", async () => {
    if (!browser) return;
    const p = await open(den.s(), "/");
    expect(await shellPage(p)).toBe("server-agent");
    await p.waitForSelector("#sa-pane [data-id]", { timeout: 20_000 });
    expect(den.s().made).toHaveLength(1);
    await p.goto(`${den.s().base}/`);
    expect(await shellPage(p)).not.toBe("server-agent");
    expect(den.s().made).toHaveLength(1);
    expect(errors).toEqual([]);
    await p.context().close();
  }, 90_000);
});

describe("the sidebar and Agents before the agent has ever started", () => {
  const den = withServer({ serverAgent: "never" });

  it("the sidebar's first Develop entry is the agent's page", async () => {
    if (!browser) return;
    const p = await open(den.s(), "/agents");
    await p.waitForSelector('#den-shell a[data-nav="server-agent"]', {
      state: "attached",
      timeout: 20_000,
    });
    const order = await p.$$eval("#den-shell a[data-nav]", (xs) =>
      xs.map((x) => (x as HTMLElement).dataset.nav),
    );
    expect(order.indexOf("server-agent")).toBeLessThan(
      order.indexOf("local-dev"),
    );
    await p.context().close();
  }, 60_000);

  it("lists it first with Start, in all projects and in one", async () => {
    if (!browser) return;
    const p = await open(den.s(), "/agents");
    const serverIsFirst = () =>
      p.evaluate(
        () =>
          document
            .querySelector("#agl [data-server], #agl [data-band]")
            ?.hasAttribute("data-server") ?? false,
      );
    await p
      .locator('#agl [data-act="start-server"]')
      .waitFor({ timeout: 20_000 });
    expect(await serverIsFirst()).toBe(true);
    await pick(p, "north");
    await p.goto(`${den.s().base}/agents?project=north`);
    await p
      .locator('#agl [data-act="start-server"]')
      .waitFor({ timeout: 20_000 });
    expect(await serverIsFirst()).toBe(true);
    expect(den.s().made).toHaveLength(0);
    await p.click('#agl [data-act="start-server"]');
    await p.locator("#agl [data-server] [data-id]").waitFor({
      timeout: 20_000,
    });
    expect(den.s().made).toHaveLength(1);
    expect(errors).toEqual([]);
    await p.context().close();
  }, 90_000);
});

describe("a start that fails", () => {
  const den = withServer({ serverAgent: "never" });

  it("never stays on Starting: says why, with Sign in and Try again", async () => {
    if (!browser) return;
    const p = await open(den.s(), "/server-agent");
    await p.waitForSelector("#sa-pane [data-id]", { timeout: 20_000 });
    const pty = den.s().made[0];
    pty.emit("\r\nInvalid API key · Please run /login\r\n");
    pty.exit(1);
    const why = p.locator('[data-note="stopped-why"]');
    await why.waitFor({ timeout: 20_000 });
    expect(await why.getAttribute("data-kind")).toBe("login");
    expect(await p.locator('[data-note="starting"]').count()).toBe(0);
    expect(await p.locator('[data-act="sign-in"]').isVisible()).toBe(true);
    await p.click('[data-act="start"]');
    await p.waitForSelector("#sa-pane [data-id]", { timeout: 20_000 });
    expect(den.s().made.length).toBeGreaterThan(1);
    expect(errors).toEqual([]);
    await p.context().close();
  }, 90_000);

  it("a refused start says why and offers Try again", async () => {
    if (!browser) return;
    const p = await open(den.s(), "/agents");
    await p.route("**/api/server-agent/start", (r) =>
      r.fulfill({
        status: 503,
        json: { ok: false, error: "boom", code: "session_host" },
      }),
    );
    await p.route("**/api/server-agent", async (r) => {
      if (r.request().method() !== "GET") return r.continue();
      const res = await r.fetch();
      const j = (await res.json()) as Record<string, unknown>;
      await r.fulfill({
        response: res,
        json: { ...j, state: "none", neverStarted: true, problem: undefined },
      });
    });
    await p.goto(`${den.s().base}/server-agent`);
    const why = p.locator('[data-note="failed"]');
    await why.waitFor({ timeout: 20_000 });
    expect(await p.locator('[data-note="starting"]').count()).toBe(0);
    expect(await p.locator('[data-act="start"]').isVisible()).toBe(true);
    await p.context().close();
  }, 90_000);

  it("a start that never shows an agent ends in why and Try again", async () => {
    if (!browser) return;
    const p = await open(den.s(), "/agents");
    await p.route("**/api/server-agent/start", (r) =>
      r.fulfill({ status: 200, json: { ok: true } }),
    );
    await p.route("**/api/server-agent", async (r) => {
      if (r.request().method() !== "GET") return r.continue();
      const res = await r.fetch();
      const j = (await res.json()) as Record<string, unknown>;
      await r.fulfill({
        response: res,
        json: {
          ...j,
          state: "none",
          sessionId: undefined,
          neverStarted: true,
          problem: undefined,
        },
      });
    });
    await p.goto(`${den.s().base}/server-agent`);
    await p.locator('[data-note="failed"]').waitFor({ timeout: 40_000 });
    expect(await p.locator('[data-note="starting"]').count()).toBe(0);
    expect(await p.locator('[data-act="start"]').isVisible()).toBe(true);
    await p.context().close();
  }, 90_000);
});

describe("a Den with no agents says so and offers New agent", () => {
  const den = withServer({ serverAgent: "started" });

  it("Agents: one primary New agent button that opens the start form", async () => {
    if (!browser) return;
    const p = await open(den.s(), "/agents");
    const none = p.locator('[data-empty="agents"]');
    await none.waitFor({ timeout: 20_000 });
    const btn = none.locator('[data-act="new-agent"]');
    expect(await btn.getAttribute("class")).toContain("primary");
    await btn.click();
    await p.locator("#ag-dlg[open]").waitFor({ timeout: 20_000 });
    expect(await p.locator("#ag-name").isVisible()).toBe(true);
    expect(den.s().made).toHaveLength(0);
    await p.context().close();
  }, 90_000);

  it("a project's page: the Agents table is never blank, and New agent carries the project", async () => {
    if (!browser) return;
    const p = await open(den.s(), "/local-dev?project=north");
    const btn = p.locator('#agents-section [data-act="new-agent"]');
    await btn.waitFor({ timeout: 20_000 });
    await btn.click();
    await p.locator("#ag-dlg[open]").waitFor({ timeout: 20_000 });
    expect(new URL(p.url()).pathname).toBe("/agents");
    expect(await p.locator("#ag-ws").inputValue()).toBe("north");
    await p.context().close();
  }, 90_000);

  it("the top bar: New agent while there are none, gone once there is one", async () => {
    if (!browser) return;
    const p = await open(den.s(), "/services");
    const btn = p.locator("#den-new-agent");
    await btn.waitFor({ timeout: 20_000 });
    expect(await btn.getAttribute("class")).toContain("primary");
    expect(await btn.getAttribute("href")).toMatch(/^\/agents\?.*start=1/);
    den.s().seed({
      id: "helper",
      workspace: "north",
      stoppedAt: "2026-11-06T10:00:00.000Z",
    });
    const counted = p.waitForResponse("**/api/sessions/helpers");
    await p.reload();
    await counted;
    await btn.waitFor({ state: "hidden", timeout: 20_000 });
    await p.context().close();
  }, 90_000);
});

describe("point 5: a brand-new Den reaches a running agent with no typed commands", () => {
  const den = withServer({ fresh: true });

  it("first load ends with the agent running", async () => {
    if (!browser) return;
    const p = await open(den.s(), "/");
    await p.waitForSelector("#sa-pane [data-id]", { timeout: 20_000 });
    const state = await p.evaluate(async () => {
      const r = await fetch("/api/server-agent");
      return ((await r.json()) as { state: string }).state;
    });
    expect(state).toBe("running");
    await p.context().close();
  }, 90_000);
});

describe("a Den with projects and no runtime keeps its home page", () => {
  const den = withServer({ serverAgent: "never", runtime: "missing" });

  it("opens on Projects, not on an agent that can't start", async () => {
    if (!browser) return;
    const p = await open(den.s(), "/");
    expect(await shellPage(p)).not.toBe("server-agent");
    await p.context().close();
  }, 60_000);
});
