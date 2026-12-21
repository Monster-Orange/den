import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type ChildProcess } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { Browser, BrowserContext, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import { startDenServer } from "../../child-servers.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { denAuth } from "./helpers/den-auth.js";
import { launchBrowser } from "../helpers/browser.js";
import { GateStore } from "../../../src/gate/store.js";

const ENGINE = path.resolve(__dirname, "../../..");
let browser: Browser | null = null;
let tmp = "";
let stateDir = "";
let port = 0;
let server: ChildProcess;
let leftBehind = "";

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  leftBehind = new GateStore({
    dir: process.env.DEN_GATE_DIR,
    now: () => Date.now() - 60 * 60_000,
  }).ask({
    kind: "cpu",
    who: "another test",
    label: "left behind",
    pid: process.pid,
    estimateMin: 1,
  }).id;
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-bar-")));
  const root = path.join(tmp, "dist");
  stateDir = path.join(tmp, "home", ".den");
  fs.mkdirSync(path.join(root, "config"), { recursive: true });
  fs.writeFileSync(path.join(root, "den.yml"), "product:\n  name: den\n");
  fs.writeFileSync(
    path.join(root, "config", "den.yml"),
    "environments: [local]\n",
  );
  const started = await startDenServer(
    path.join(ENGINE, "node_modules", ".bin", "tsx"),
    [path.join(ENGINE, "src", "ui", "server", "index.ts")],
    {
      cwd: root,
      env: {
        ...process.env,
        DEN_ROOT: root,
        DEN_ENGINE_ROOT: ENGINE,
        DEN_HOME: stateDir,
        HOME: path.join(tmp, "home"),
        DEN_NO_OPEN: "1",
        NO_COLOR: "1",
      },
    },
    {
      timeoutMs: 60_000,
      ...(process.env.DEN_TEST_PORT
        ? { pickPort: () => Promise.resolve(Number(process.env.DEN_TEST_PORT)) }
        : {}),
    },
  );
  server = started.server;
  port = started.port;
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [server],
    after: () => {
      if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
      if (leftBehind)
        new GateStore({ dir: process.env.DEN_GATE_DIR }).release(leftBehind);
    },
  });
});

const skip = () => !browser;
const base = () => `http://localhost:${port}`;
let held = "";

beforeAll(async () => {
  if (skip()) return;
  const r = await fetch(`${base()}/api/approvals`, {
    method: "POST",
    headers: { "content-type": "application/json", ...denAuth(stateDir) },
    body: JSON.stringify({
      action: "gate_box_set",
      args: {
        box: { name: "box1", ssh: "runner@box1.example", browser_slots: 2 },
      },
    }),
  });
  expect(r.status).toBe(202);
  held = ((await r.json()) as { id: string }).id;
}, 30_000);

async function bellAt(
  width: number,
  before?: (ctx: BrowserContext) => Promise<void>,
  at = "/",
): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width, height: width < 600 ? 844 : 900 },
    ...(width < 600 ? { hasTouch: true, isMobile: true } : {}),
    reducedMotion: "reduce",
  });
  await before?.(ctx);
  const p = await ctx.newPage();
  await signInPage(p, stateDir, base(), at);
  const later = p.locator("#den-ap-later");
  await later.waitFor({ timeout: 20_000 });
  await later.click();
  await p.click("#den-bell");
  await p.locator(`[data-ap-row="${held}"]`).waitFor({ timeout: 15_000 });
  return p;
}

const row = (p: Page) => p.locator(`[data-ap-row="${held}"]`);
async function rect(p: Page, sel: string) {
  const r = await p.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return { x: b.x, y: b.y, width: b.width, height: b.height };
  }, sel);
  if (!r) throw new Error(`${sel} is not on the page`);
  return r;
}
const inRow = (sel: string) => `[data-ap-row="${held}"] ${sel}`;
const box = (p: Page, bell: string) => rect(p, inRow(`[data-bell="${bell}"]`));

const keyboardNow = (p: Page) =>
  p.evaluate(() => {
    const a = document.activeElement as HTMLElement | null;
    const start = (window as { reviewAtStart?: Element }).reviewAtStart;
    const review = document.querySelector('[data-ap-row] [data-bell="review"]');
    return JSON.stringify({
      active: a
        ? `${a.tagName}${JSON.stringify(a.dataset)}${a.id ? `#${a.id}` : ""}`
        : null,
      pageHasFocus: document.hasFocus(),
      panelOpen: document
        .querySelector("#den-bell")
        ?.getAttribute("aria-expanded"),
      reviewAtStartConnected: start?.isConnected ?? null,
      sameReviewAsAtStart: start ? start === review : null,
    });
  });
async function reviewHasKeyboard(p: Page, ms: number, when: string) {
  try {
    await p.waitForFunction(
      () => (document.activeElement as HTMLElement)?.dataset?.bell === "review",
      null,
      { timeout: ms },
    );
  } catch {
    throw new Error(
      `Review doesn't have the keyboard ${when}: ${await keyboardNow(p)}`,
    );
  }
}
describe("the bell's Allow row: Review", () => {
  it("a slot in the worker's gate folder never reaches this server's bell", async () => {
    if (skip()) return;
    const p = await bellAt(1440);
    expect(await p.locator('[data-kind="gate_overrun"]').count()).toBe(0);
    await p.context().close();
  });

  for (const width of [390, 1440])
    it(`at ${width}: a tap opens the lines and another closes them; Allow and Deny stay put`, async () => {
      if (skip()) return;
      const p = await bellAt(width);
      const review = row(p).locator('[data-bell="review"]');
      const det = row(p).locator("[data-ap-det]");
      await expect(review.getAttribute("aria-expanded")).resolves.toBe("false");
      expect(await det.isVisible()).toBe(false);
      const before = {
        allow: await box(p, "allow"),
        deny: await box(p, "deny"),
      };
      if (width < 600)
        expect((await box(p, "review")).height).toBeGreaterThanOrEqual(44);

      const press = () => (width < 600 ? review.tap() : review.click());
      await press();
      await p.waitForFunction(
        (id) =>
          document
            .querySelector(`[data-ap-row="${id}"] [data-bell="review"]`)
            ?.getAttribute("aria-expanded") === "true",
        held,
      );
      expect(await det.isVisible()).toBe(true);
      const lines = await det.locator("[data-ap-line]").allTextContents();
      expect(lines.length).toBeGreaterThan(1);
      await expect(
        det.evaluate((el) => getComputedStyle(el).borderTopWidth),
      ).resolves.toBe("1px");
      expect(lines.some((l) => l.includes("box1"))).toBe(true);
      await reviewHasKeyboard(p, 5_000, "after the tap");
      for (const k of ["allow", "deny"] as const) {
        const now = await box(p, k);
        for (const d of ["x", "y", "width", "height"] as const)
          expect(Math.round(now[d])).toBe(Math.round(before[k][d]));
      }
      const pop = await rect(p, "#den-bell-pop");
      const d = await rect(p, inRow("[data-ap-det]"));
      expect(d.x + d.width).toBeLessThanOrEqual(pop.x + pop.width + 1);
      if (process.env.DEN_SHOTS_DIR) {
        fs.mkdirSync(process.env.DEN_SHOTS_DIR, { recursive: true });
        await p.locator("#den-bell-pop").screenshot({
          path: path.join(
            process.env.DEN_SHOTS_DIR,
            `bell-review-${width}.png`,
          ),
        });
      }

      await press();
      await p.waitForFunction(
        (id) =>
          document
            .querySelector(`[data-ap-row="${id}"] [data-bell="review"]`)
            ?.getAttribute("aria-expanded") === "false",
        held,
      );
      expect(await det.isVisible()).toBe(false);
      await p.context().close();
    }, 60_000);
});

describe("the bell keeps the keyboard across a refresh that drops the row (issue 1332)", () => {
  async function answers(p: Page): Promise<{ dropping: boolean }> {
    const c = { dropping: false };
    await p.route("**/api/notifications", async (r) => {
      if (r.request().method() !== "GET") return r.continue();
      const drop = c.dropping;
      const res = await r.fetch();
      const b = (await res.json()) as { waiting?: unknown[] };
      await r.fulfill({
        response: res,
        json: drop ? { ...b, waiting: [] } : b,
      });
    });
    return c;
  }
  const refresh = (p: Page) =>
    p.evaluate(() => window.dispatchEvent(new Event("focus")));
  const focused = (p: Page) =>
    p.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      return a?.dataset?.bell ?? a?.tagName ?? "";
    });
  async function focusReview(p: Page) {
    const review = row(p).locator('[data-bell="review"]');
    await review.evaluate((el) => {
      (window as { reviewAtStart?: Element }).reviewAtStart = el;
    });
    await review.focus();
    await reviewHasKeyboard(p, 5_000, "before the row drops");
  }
  async function dropTheRow(p: Page) {
    const c = await answers(p);
    c.dropping = true;
    await refresh(p);
    await row(p).waitFor({ state: "detached" });
    return () => {
      c.dropping = false;
      return refresh(p);
    };
  }

  it.skip("a person who moved focus elsewhere meanwhile keeps it", async () => {
    if (skip()) return;
    const p = await bellAt(1440);
    await focusReview(p);
    const bringBack = await dropTheRow(p);
    await p.focus("#den-bell");
    await bringBack();
    await row(p).waitFor();
    expect(await focused(p)).toBe("BUTTON");
    expect(await p.evaluate(() => document.activeElement?.id)).toBe("den-bell");
    await p.context().close();
  }, 60_000);

  it("an answer that lands after a newer one is never drawn", async () => {
    if (skip()) return;
    const p = await bellAt(1440);
    const back = await p.evaluate(async (id) => {
      const real = window.fetch.bind(window);
      let free = () => {};
      const late = new Promise<void>((r) => (free = r));
      let n = 0;
      window.fetch = (async (u: RequestInfo | URL, o?: RequestInit) => {
        const mine = String(u).endsWith("/api/notifications") && !o?.method;
        const first = mine && ++n === 1;
        const r = await real(u, o);
        if (!mine) return r;
        const b = await r.json();
        if (first) await late;
        const json = first ? b : { ...b, waiting: [] };
        return { ok: true, json: async () => json } as Response;
      }) as typeof fetch;
      const sel = `[data-ap-row="${id}"]`;
      const gone = new Promise<void>((res) => {
        const mo = new MutationObserver(() => {
          if (!document.querySelector(sel)) (mo.disconnect(), res());
        });
        mo.observe(document.body, { subtree: true, childList: true });
      });
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("focus"));
      await gone;
      free();
      await new Promise<void>((r) => {
        const ch = new MessageChannel();
        ch.port1.onmessage = () => r();
        ch.port2.postMessage(0);
      });
      return !!document.querySelector(sel);
    }, held);
    expect(back).toBe(false);
    await p.context().close();
  }, 60_000);

  async function lateTerminal(ctx: BrowserContext) {
    let connect = () => {};
    const t = {
      late: false,
      connected: new Promise<void>((r) => (connect = r)),
    };
    await ctx.routeWebSocket(/\/api\/sessions\/[^/]+\/io/, () => connect());
    await ctx.route("**/api/server-agent", async (r) => {
      if (r.request().method() !== "GET") return r.continue();
      try {
        const res = await r.fetch();
        const b = (await res.json()) as object;
        await r.fulfill({
          response: res,
          json: t.late ? { ...b, state: "running", sessionId: "late-1" } : b,
        });
      } catch {
        return;
      }
    });
    return t;
  }
  const flush = (p: Page) =>
    p.evaluate(
      () =>
        new Promise<void>((r) => {
          const ch = new MessageChannel();
          ch.port1.onmessage = () => r();
          ch.port2.postMessage(0);
        }),
    );

  const reread = (p: Page) =>
    p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

  it("a terminal that connects late never takes the keyboard from Review", async () => {
    if (skip()) return;
    let t!: Awaited<ReturnType<typeof lateTerminal>>;
    const p = await bellAt(
      1440,
      async (ctx) => {
        t = await lateTerminal(ctx);
      },
      "/server-agent",
    );
    await focusReview(p);
    t.late = true;
    await reread(p);
    await t.connected;
    await flush(p);
    await reviewHasKeyboard(p, 1_000, "after the terminal connected");
    await p.context().close();
  }, 60_000);

  it("a terminal that connects with nothing focused takes the keyboard", async () => {
    if (skip()) return;
    const ctx = await browser!.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
    });
    const t = await lateTerminal(ctx);
    const p = await ctx.newPage();
    await signInPage(p, stateDir, base(), "/server-agent");
    await p.locator("#den-ap-later").click();
    t.late = true;
    await reread(p);
    await t.connected;
    await flush(p);
    await p.waitForFunction(
      () => document.activeElement?.tagName === "TEXTAREA",
      null,
      { timeout: 5_000 },
    );
    await ctx.close();
  }, 60_000);
});
