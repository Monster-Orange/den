import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { until } from "../helpers/find.js";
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

async function shots(p: Page, name: string) {
  const dir = process.env.SHOTS_2257;
  if (!dir) return;
  for (const [size, width, height] of [
    ["1280", 1280, 860],
    ["390", 390, 844],
  ] as const) {
    await p.setViewportSize({ width, height });
    for (const theme of ["light", "dark"] as const) {
      await p.emulateMedia({ colorScheme: theme });
      await p.screenshot({ path: `${dir}/${name}-${size}-${theme}.png` });
    }
  }
  await p.setViewportSize({ width: 1280, height: 860 });
}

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

describe("a start that fails", () => {
  const den = withServer({ serverAgent: "never" });

  it("never stays on Starting: says why, with Sign in and Try again", async () => {
    if (!browser) return;
    const p = await open(den.s(), "/");
    await p.waitForSelector("#sa-pane [data-id]", { timeout: 20_000 });
    const pty = den.s().made[0];
    pty.emit("\r\nInvalid API key · Please run /login\r\n");
    pty.exit(1);
    const why = p.locator('[data-note="stopped-why"]');
    await why.waitFor({ timeout: 20_000 });
    expect(await why.getAttribute("data-kind")).toBe("login");
    expect(await p.locator('[data-note="starting"]').count()).toBe(0);
    const before = den.s().made.length;
    await p.click('[data-act="sign-in"]');
    await p.waitForSelector("#sa-pane [data-id]", { timeout: 20_000 });
    expect(den.s().made.length).toBe(before + 1);
    expect(new URL(p.url()).search).toBe("");
    await p.waitForFunction(
      () => !!document.activeElement?.closest("#sa-pane [data-id]"),
    );
    expect(errors).toEqual([]);
    await p.context().close();
  }, 90_000);

});

describe("a start that is refused or shows nothing", () => {
  const den = withServer({ serverAgent: "never" });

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
    await p.goto(`${den.s().base}/`);
    const why = p.locator('[data-note="failed"]');
    await why.waitFor({ timeout: 20_000 });
    expect(await why.textContent()).toContain("boom");
    await why.evaluate((el) => el.setAttribute("data-before", ""));
    await p.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    await p.waitForFunction(() => !document.querySelector("[data-before]"));
    expect(await why.textContent()).toContain("boom");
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
    await p.goto(`${den.s().base}/`);
    const why = p.locator('[data-note="failed"]');
    await why.waitFor({ timeout: 40_000 });
    expect(await why.getAttribute("data-why")).toBe("unknown");
    expect(await p.locator('[data-note="starting"]').count()).toBe(0);
    expect(await p.locator('[data-act="start"]').isVisible()).toBe(true);
    await p.context().close();
  }, 90_000);
});

async function pickScope(p: Page, scope: string) {
  const status = await p.evaluate(async (scope) => {
    const csrf = document.cookie.match(/den_csrf=([^;]+)/)?.[1] ?? "";
    const r = await fetch("/api/scope", {
      method: "POST",
      headers: { "content-type": "application/json", "x-den-csrf": csrf },
      body: JSON.stringify({ scope }),
    });
    return r.status;
  }, scope);
  expect(status).toBe(200);
}

async function statusSays(p: Page, over: Record<string, unknown>) {
  await p.route("**/api/server-agent", async (r) => {
    if (r.request().method() !== "GET") return r.continue();
    const res = await r.fetch();
    const j = (await res.json()) as Record<string, unknown>;
    await r.fulfill({ response: res, json: { ...j, ...over } });
  });
}

describe("Den agent opened from the menu or the Agents list", () => {
  const den = withServer({ serverAgent: "never" });
  const startButton = '#sa-body [data-act="start"]';

  it("never started: a box with Start, and nothing starts by itself", async () => {
    if (!browser) return;
    const p = await open(den.s(), "/server-agent");
    await p.locator('[data-note="never"]').waitFor({ timeout: 20_000 });
    expect(await p.locator(startButton).isVisible()).toBe(true);
    expect(await p.locator('[data-act="fresh"]').count()).toBe(0);
    const topNew = p.locator("#den-new-agent");
    await topNew.waitFor({ timeout: 20_000 });
    expect(await topNew.getAttribute("class")).not.toContain("primary");
    expect(den.s().made).toHaveLength(0);
    await p.context().close();
  }, 90_000);

  it("Agents list: the never-started row has Start, and starts nothing", async () => {
    if (!browser) return;
    const p = await open(den.s(), "/agents");
    const row = p.locator('[data-band="this-den"] [data-state="never"]');
    await row.waitFor({ timeout: 20_000 });
    expect(
      await row.locator('[data-act="start-this-den"]').isVisible(),
    ).toBe(true);
    const newAgent = p.locator('[data-empty="agents"] [data-act="new-agent"]');
    expect(await newAgent.getAttribute("class")).not.toContain("primary");
    expect(await newAgent.getAttribute("class")).toContain("den-btn");
    expect(den.s().made).toHaveLength(0);
    await p.context().close();
  }, 90_000);

  it("removed: not called never started, on the page, at home or in Agents", async () => {
    if (!browser) return;
    const p = await open(den.s(), "/agents");
    await statusSays(p, { state: "none", neverStarted: false });
    for (const at of ["/server-agent", "/"]) {
      await p.goto(`${den.s().base}${at}`);
      await p.locator('[data-note="idle"]').waitFor({ timeout: 20_000 });
      expect(await p.locator('[data-note="never"]').count()).toBe(0);
    }
    await p.goto(`${den.s().base}/agents`);
    await p.waitForSelector('[data-none]');
    expect(await p.locator('[data-state="never"]').count()).toBe(0);
    expect(den.s().made).toHaveLength(0);
    await p.context().close();
  }, 90_000);
});

describe("2257: the Den agent ran before and has no row", () => {
  const den = withServer({ serverAgent: "never" });

  it("Agents, a project picked: not running, with Start beside the one primary New agent", async () => {
    if (!browser) return;
    const p = await open(den.s(), "/agents");
    await statusSays(p, { state: "none", neverStarted: false, kept: true });
    await p.goto(`${den.s().base}/agents?project=north`);
    const row = p.locator('[data-band="this-den"] [data-state="off"]');
    await row.waitFor({ timeout: 20_000 });
    expect(
      await row.locator('[data-act="start-this-den"]').isVisible(),
    ).toBe(true);
    expect(
      await row.locator('[data-act="start-this-den"]').getAttribute("class"),
    ).not.toContain("primary");
    expect(
      await p
        .locator('[data-empty="agents"] [data-act="new-agent"]')
        .getAttribute("class"),
    ).toContain("primary");
    expect(
      await p.locator('[data-empty="agents"] p').textContent(),
    ).toBe(
      await p.evaluate(
        `import("/agents-core.js").then((m) => m.t("ag.none.picked", { ws: "north" }))`,
      ),
    );
    await shots(p, "off");
    await pickScope(p, "all");
    await p.goto(`${den.s().base}/agents`);
    await p.locator('[data-empty="agents"] p').waitFor({ timeout: 20_000 });
    await until(
      "the all-projects sentence",
      async () =>
        (await p.locator('[data-empty="agents"] p').textContent()) ===
        (await p.evaluate(
          `import("/agents-core.js").then((m) => m.t("ag.none.projects"))`,
        )),
    );
    expect(den.s().made).toHaveLength(0);
    await p.context().close();
  }, 90_000);
});

describe("2257: Open in Agents with a project picked", () => {
  const den = withServer({ serverAgent: "never" });

  it("opens the Den agent's pane and it stays open", async () => {
    if (!browser) return;
    const p = await open(den.s(), "/");
    await p.waitForSelector("#sa-pane [data-id]", { timeout: 20_000 });
    await pickScope(p, "north");
    await p.goto(`${den.s().base}/server-agent`);
    const link = p.locator("#sa-open");
    await link.waitFor({ timeout: 20_000 });
    const id = new URL(
      (await link.getAttribute("href"))!,
      den.s().base,
    ).searchParams.get("open")!;
    await link.click();
    const pane = p.locator(`section[data-id="${id}"]`);
    await pane.waitFor({ timeout: 20_000 });
    await p.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    await p.waitForResponse((r) => r.url().includes("/api/sessions"), {
      timeout: 40_000,
    });
    expect(await pane.isVisible()).toBe(true);
    const scope = await p.evaluate(async () => {
      const r = await fetch("/api/scope");
      return ((await r.json()) as { scope?: string }).scope;
    });
    expect(scope).toBe("north");
    expect(new URL(p.url()).searchParams.get("open")).toContain(id);
    await shots(p, "open-in-agents");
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
    const p = await open(den.s(), "/local-dev?project=south");
    const btn = p.locator('#agents-section [data-act="new-agent"]');
    await btn.waitFor({ timeout: 20_000 });
    await btn.click();
    await p.locator("#ag-dlg[open]").waitFor({ timeout: 20_000 });
    expect(new URL(p.url()).pathname).toBe("/agents");
    expect(await p.locator("#ag-ws").inputValue()).toBe("south");
    await p.context().close();
  }, 90_000);

  it("the top bar: New agent while there are none, gone once there is one", async () => {
    if (!browser) return;
    den.s().seed({ id: "own", workspace: "den-server" });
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
    await btn.waitFor({ state: "detached", timeout: 40_000 });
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
