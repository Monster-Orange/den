import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";

let s: AgentsPageServer | null = null;
let browser: Browser | null = null;

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({
    userYml: "agents:\n  max_concurrent: 8\n",
  });
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

const HOST = "[data-react-pane='agents']";
const SAVE = "[data-dn-foot='save']";
const ROW = "[data-entry='agents.resume_batch']";
const BATCH = `${ROW} input[type='number']`;

async function open(): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
  });
  await signIn(ctx, s!.stateDir, s!.base);
  const p = await ctx.newPage();
  await p.goto(`${s!.base}/?settings=agents`);
  await p.waitForSelector(HOST, { state: "attached", timeout: 15_000 });
  await p.waitForSelector(HOST, { state: "attached" });
  return p;
}

const reveal = async (p: Page) => {
  await p.click("[aria-controls='dn-more-agents']");
};

const stored = (p: Page) =>
  p.evaluate(async () => {
    const r = await fetch("/api/settings");
    return (await r.json()) as { agents_resume?: { batch?: number } };
  });

async function saveAnswered(p: Page): Promise<void> {
  const [res] = await Promise.all([
    p.waitForResponse(
      (r) =>
        r.url().includes("/api/settings") && r.request().method() !== "GET",
      { timeout: 15_000 },
    ),
    p.click(SAVE),
  ]);
  expect(res.status()).toBe(200);
}

describe("2947: the agents settings pane is the React pane", () => {
  it("shows the pane's plain rows as React rows inside the one shell footer", async () => {
    if (!browser) return;
    const p = await open();
    await reveal(p);
    await p.waitForSelector(BATCH);
    expect(await p.inputValue(BATCH)).toBe("4");
    expect(await p.$$(SAVE)).toHaveLength(1);
    expect(await p.$$("[data-react-pane] [data-act='save']")).toHaveLength(0);
    expect(await p.isDisabled(SAVE)).toBe(true);
    await p.context().close();
  });

  it("an edit marks the row changed and wakes Save; Save stores it on the server through the client", async () => {
    if (!browser) return;
    const p = await open();
    await reveal(p);
    await p.fill(BATCH, "7");
    await p.waitForSelector(`${ROW}[data-dn-changed]`);
    await p.waitForFunction(
      () => document.querySelector("[data-dn-savestatus]")?.textContent !== "",
    );
    expect((await stored(p)).agents_resume?.batch).not.toBe(7);
    expect(await p.isDisabled(SAVE)).toBe(false);
    await saveAnswered(p);
    expect((await stored(p)).agents_resume?.batch).toBe(7);
    await p.context().close();
  });
  it("Save goes through window.denQuery: one mutation runs and the settings data in the shared cache is replaced", async () => {
    if (!browser) return;
    const p = await open();
    await reveal(p);
    await p.fill(BATCH, "6");
    await p.waitForSelector(`${ROW}[data-dn-changed]`);
    const probe = () =>
      p.evaluate(() => {
        const q = (
          window as unknown as {
            denQuery: {
              client: {
                getMutationCache(): { getAll(): unknown[] };
                getQueryState(k: unknown[]): { dataUpdatedAt: number };
              };
            };
          }
        ).denQuery.client;
        return {
          mutations: q.getMutationCache().getAll().length,
          updatedAt: q.getQueryState(["settings", "agents"]).dataUpdatedAt,
        };
      });
    const before = await probe();
    await saveAnswered(p);
    expect((await stored(p)).agents_resume?.batch).toBe(6);
    await p.waitForFunction(
      (n) => {
        const all = (
          window as unknown as {
            denQuery: {
              client: {
                getMutationCache(): {
                  getAll(): { state: { status: string } }[];
                };
              };
            };
          }
        ).denQuery.client
          .getMutationCache()
          .getAll();
        return all.length > n && all[all.length - 1].state.status === "success";
      },
      before.mutations,
      { timeout: 15_000 },
    );
    const after = await probe();
    expect(after.mutations).toBe(before.mutations + 1);
    expect(after.updatedAt).toBeGreaterThan(before.updatedAt);
    await p.context().close();
  });

  it("a row is laid out in every frame while the React row takes its place", async () => {
    if (!browser) return;
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      reducedMotion: "reduce",
    });
    await signIn(ctx, s!.stateDir, s!.base);
    let release = () => {};
    const hold = new Promise<void>((r) => (release = r));
    await ctx.route(/\/islands\/settings\.js/, async (route) => {
      await hold;
      await route.continue();
    });
    const p = await ctx.newPage();
    await p.goto(`${s!.base}/?settings=agents`);
    const SEEN = "[data-entry='agents.max_concurrent']";
    await p.waitForSelector(SEEN, { state: "visible", timeout: 15_000 });
    await p.evaluate(`(() => {
      window.__gaps = 0;
      window.__frames = 0;
      const tick = () => {
        const r = document.querySelector("${SEEN}")?.getBoundingClientRect();
        window.__frames++;
        if (!r || r.height === 0) window.__gaps++;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    })()`);
    release();
    await p.waitForSelector(`[data-react-row='agents.max_concurrent']`, {
      state: "attached",
      timeout: 15_000,
    });
    await p.waitForFunction(
      () =>
        !document.querySelector(
          "[data-entry='agents.max_concurrent'] ~ [data-entry='agents.max_concurrent']",
        ),
    );
    const after = (await p.evaluate(`window.__frames`)) as number;
    await p.waitForFunction(
      (n) => (window as unknown as { __frames: number }).__frames > n + 30,
      after,
    );
    const seen = (await p.evaluate(
      `({ gaps: window.__gaps, frames: window.__frames })`,
    )) as { gaps: number; frames: number };
    expect(seen.frames).toBeGreaterThan(5);
    expect(seen.gaps).toBe(0);
    expect(await p.$$(SEEN)).toHaveLength(1);
    await p.context().close();
  });

  it("text typed into a row before the React row takes its place is still there, marked changed, once it has", async () => {
    if (!browser) return;
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      reducedMotion: "reduce",
    });
    await signIn(ctx, s!.stateDir, s!.base);
    let release = () => {};
    const hold = new Promise<void>((r) => (release = r));
    await ctx.route(/\/islands\/settings\.js/, async (route) => {
      await hold;
      await route.continue();
    });
    const p = await ctx.newPage();
    await p.goto(`${s!.base}/?settings=agents`);
    await p.waitForSelector(ROW, { state: "attached", timeout: 15_000 });
    await reveal(p);
    await p.waitForSelector(BATCH);
    expect(await p.$$(HOST)).toHaveLength(0);
    const typed = String(Number(await p.inputValue(BATCH)) + 3);
    await p.locator(BATCH).fill(typed);
    await p.locator(BATCH).blur();
    release();
    await p.waitForSelector(HOST, { state: "attached", timeout: 15_000 });
    await p.waitForFunction(
      (sel) => !!document.querySelector(sel),
      `${ROW}[data-dn-changed]`,
    );
    expect(await p.inputValue(BATCH)).toBe(typed);
    expect(await p.isDisabled(SAVE)).toBe(false);
    await p.context().close();
  });

  it("a field whose text is selected when the React rows arrive keeps the selection: typing replaces the old value", async () => {
    if (!browser) return;
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      reducedMotion: "reduce",
    });
    await signIn(ctx, s!.stateDir, s!.base);
    let release = () => {};
    const hold = new Promise<void>((r) => (release = r));
    await ctx.route(/\/islands\/settings\.js/, async (route) => {
      await hold;
      await route.continue();
    });
    const p = await ctx.newPage();
    await p.goto(`${s!.base}/?settings=agents`);
    await p.waitForSelector(ROW, { state: "attached", timeout: 15_000 });
    await reveal(p);
    await p.waitForSelector(BATCH);
    const typed = String(Number(await p.inputValue(BATCH)) + 7);
    await p.locator(BATCH).selectText();
    release();
    await p.waitForSelector("[data-react-row='agents.max_concurrent'] input", {
      state: "attached",
      timeout: 15_000,
    });
    await p.keyboard.insertText(typed);
    expect(await p.inputValue(BATCH)).toBe(typed);
    await p.waitForSelector(`${ROW}[data-dn-changed]`);
    expect(await p.isDisabled(SAVE)).toBe(false);
    await p.context().close();
  });
});
