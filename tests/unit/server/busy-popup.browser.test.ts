import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { pageImport } from "./helpers/page-import.js";
import { shortDots } from "./helpers/short-dots.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
const errors: string[] = [];

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [s],
  });
});

const skip = () => !browser;
const PROBE = "/api/busy-probe";

interface Stub {
  ids: string[];
  plan: [number, number][];
}

async function page(width = 1280, clock = false): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width, height: 800 },
    reducedMotion: "reduce",
  });
  await ctx.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const st = document.createElement("style");
      st.textContent = "#cl-overlay{display:none!important}";
      document.head.appendChild(st);
    });
  });
  const p = await ctx.newPage();
  if (clock) await p.clock.install();
  p.on("pageerror", (e) => errors.push(e.message));
  await signInPage(p, s!.stateDir, s!.base, "/services");
  await p.waitForFunction(() => !!(window as { denShell?: unknown }).denShell);
  await shortDots(p);
  return p;
}

async function stub(p: Page, plan: [number, number][]): Promise<Stub> {
  const st: Stub = { ids: [], plan };
  await p.route(`**${PROBE}`, async (r) => {
    st.ids.push(r.request().headers()["x-den-request-id"] ?? "");
    const [ms, status] = plan[Math.min(st.ids.length - 1, plan.length - 1)]!;
    if (ms) await new Promise((res) => setTimeout(res, ms));
    await r.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(
        status < 400
          ? { ok: true, n: st.ids.length }
          : { ok: false, error: "it broke" },
      ),
    });
  });
  return st;
}

const start = (p: Page) =>
  p.evaluate((url) => {
    const b = document.createElement("button");
    b.id = "bz-btn";
    b.textContent = "Link ticked projects";
    document.body.append(b);
    type Fn = (...a: unknown[]) => Promise<unknown>;
    const shell = (
      window as unknown as { denShell: { busyAction: Fn; api: Fn } }
    ).denShell;
    const w = window as unknown as { bzT0: number; bzShownAt: number | null };
    w.bzShownAt = null;
    new MutationObserver((_r, mo) => {
      if (document.querySelector("den-busy")) {
        w.bzShownAt = performance.now();
        mo.disconnect();
      }
    }).observe(document.body, {
      subtree: true,
      childList: true,
    });
    w.bzT0 = performance.now();
    const wp = window as unknown as { bzProbeAt: number | null };
    wp.bzProbeAt = null;
    setTimeout(() => (wp.bzProbeAt = performance.now()), 300);
    (window as unknown as { bzDone: unknown }).bzDone = shell.busyAction(
      "link",
      (headers: Record<string, string>) =>
        shell.api("POST", url, {}, { headers }),
      { button: b, success: () => "Done: linked." },
    );
  }, PROBE);

const dlg = (p: Page) => p.locator("den-busy > [data-bz-card]");

describe("BUSY-1: the working card", () => {
  it("a slow answer: the button holds (disabled, aria-busy) with no card, then Success gives it back with a toast", async () => {
    if (skip()) return;
    const p = await page(1280, true);
    await stub(p, [[2000, 200]]);
    await p.evaluate(
      `${pageImport("/page-kit/ui/busy-den.js")}.then(() => true)`,
    );
    await p.clock.pauseAt((await p.evaluate(() => Date.now())) + 1000);
    await start(p);
    await expect(p.locator("#bz-btn").isDisabled()).resolves.toBe(true);
    await expect(p.locator("#bz-btn").getAttribute("aria-busy")).resolves.toBe(
      "true",
    );
    await p.clock.runFor(1500);
    expect(await p.locator("den-busy").count()).toBe(0);
    await expect(p.locator("#bz-btn").getAttribute("aria-busy")).resolves.toBe(
      "true",
    );
    await p.clock.resume();
    await p
      .locator(".den-toast", { hasText: "Done: linked." })
      .waitFor({ timeout: 5000 });
    expect(await p.locator("den-busy").count()).toBe(0);
    await expect(p.locator("#bz-btn").isDisabled()).resolves.toBe(false);
    expect(await p.evaluate(() => document.activeElement?.id)).toBe("bz-btn");
  }, 30_000);

  it("a fast answer (100 ms): no card ever", async () => {
    if (skip()) return;
    const p = await page(1280, true);
    let answer: () => void = () => {};
    const held = new Promise<void>((r) => (answer = r));
    await p.route(`**${PROBE}`, async (r) => {
      await held;
      await r.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, n: 1 }),
      });
    });
    await p.evaluate(
      `${pageImport("/page-kit/ui/busy-den.js")}.then(() => true)`,
    );
    await p.evaluate(() => {
      (window as unknown as { seen: boolean }).seen = false;
      new MutationObserver(() => {
        if (document.querySelector("den-busy"))
          (window as unknown as { seen: boolean }).seen = true;
      }).observe(document.body, { subtree: true, childList: true });
    });
    await p.clock.pauseAt((await p.evaluate(() => Date.now())) + 1000);
    await start(p);
    await p.clock.runFor(100);
    const seen = () =>
      p.evaluate(() => (window as unknown as { seen: boolean }).seen);
    expect(await seen()).toBe(false);
    answer();
    const data = await p.evaluate(
      () => (window as unknown as { bzDone: Promise<unknown> }).bzDone,
    );
    expect(data).toMatchObject({ ok: true });
    await p.clock.runFor(1000);
    expect(await seen()).toBe(false);
  }, 30_000);

  it("a 500: Failure says so; Try again sends once more, under a new id", async () => {
    if (skip()) return;
    const p = await page();
    const st = await stub(p, [
      [0, 500],
      [0, 200],
    ]);
    await start(p);
    await p.focus("#bz-btn");
    await dlg(p).locator('[data-bz="retry"]').waitFor({ timeout: 5000 });
    expect(await dlg(p).getAttribute("data-state")).toBe("failure");
    expect(await dlg(p).getAttribute("role")).toBe("alert");
    await expect(dlg(p).locator("pre").textContent()).resolves.toContain(
      `request ${st.ids[0]}`,
    );
    await expect(p.locator("#bz-btn").getAttribute("aria-busy")).resolves.toBe(
      null,
    );
    const acts = await dlg(p)
      .locator("[data-bz-ft] button")
      .evaluateAll((bs) => bs.map((b) => (b as HTMLElement).dataset.bz));
    expect(acts).toEqual(["details", "retry"]);
    expect(await p.evaluate(() => document.activeElement?.id)).toBe("bz-btn");
    await dlg(p).locator('[data-bz="retry"]').click();
    await p.waitForFunction(
      () => !!document.querySelector('body > [role="status"]'),
      null,
      {
        timeout: 5000,
      },
    );
    expect(await p.locator("den-busy").count()).toBe(0);
    expect(await p.evaluate(() => document.activeElement?.id)).toBe("bz-btn");
    expect(st.ids).toHaveLength(2);
    expect(st.ids[0]).toMatch(/^[A-Za-z0-9-]{8,64}$/);
    expect(st.ids[1]).toMatch(/^[A-Za-z0-9-]{8,64}$/);
    expect(st.ids[1]).not.toBe(st.ids[0]);
  }, 30_000);

  it("60 s with no answer: No answer; Check again asks how the id ended and never resends", async () => {
    if (skip()) return;
    const p = await page(1280, true);
    const st = await stub(p, [[600_000, 200]]);
    const asked: string[] = [];
    await p.route("**/requests/*", async (r) => {
      asked.push(r.request().url());
      await r.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: "x",
          state: "done",
          result: { ok: true },
          finishedAt: new Date().toISOString(),
        }),
      });
    });
    await start(p);
    await p.clock.runFor(12_000);
    expect(await p.locator("den-busy").count()).toBe(0);
    await expect(p.locator("#bz-btn").getAttribute("aria-busy")).resolves.toBe(
      "true",
    );
    await p.clock.runFor(50_000);
    await dlg(p).waitFor({ state: "visible" });
    await dlg(p).locator('[data-bz="check"]').waitFor();
    expect(await dlg(p).getAttribute("data-state")).toBe("noanswer");
    expect(await dlg(p).getAttribute("role")).toBe("alert");
    await dlg(p).locator('[data-bz="check"]').click();
    await p.clock.runFor(1000);
    await p.locator("den-busy").waitFor({ state: "detached", timeout: 5000 });
    expect(await p.locator(".den-toast").count()).toBeGreaterThan(0);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain(st.ids[0]);
    expect(st.ids).toHaveLength(1);
  }, 60_000);

  it("at 390 the Failure footer wraps inside the card, Try again alone on the last row", async () => {
    if (skip()) return;
    const p = await page(390);
    let release = () => {};
    const held = new Promise<void>((res) => (release = res));
    await p.route(/\/toast\.css$/, async (r) => {
      await held;
      await r.continue();
    });
    await stub(p, [[0, 500]]);
    await start(p);
    const retry = dlg(p).locator('[data-bz="retry"]');
    await retry.waitFor({ timeout: 5000 });
    release();
    await p.waitForFunction(
      () => !!(document.getElementById("tst-css") as HTMLLinkElement).sheet,
    );
    const box = (await dlg(p).boundingBox())!;
    expect(box.width).toBeLessThanOrEqual(390 - 32 + 1);
    const r = (await retry.boundingBox())!;
    const c = (await dlg(p).locator('[data-bz="details"]').boundingBox())!;
    expect(r.x + r.width).toBeLessThanOrEqual(box.x + box.width);
    expect(r.x).toBeGreaterThanOrEqual(box.x);
    expect(r.y).toBeGreaterThanOrEqual(c.y + c.height);
    expect(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    expect(errors).toEqual([]);
  }, 30_000);
});
