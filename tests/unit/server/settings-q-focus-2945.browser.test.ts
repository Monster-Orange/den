import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser } from "playwright";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";
import { seeWhatsNew } from "./helpers/whats-new-seen.js";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({});
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: s ? [s] : [] });
});

const ROW =
  'dialog[open] [data-setting="agents.max_concurrent"], dialog[open] [data-entry="agents.max_concurrent"]';

describe("issue 2945: /settings?q=<a setting's key> lands on that row with its field focused", () => {
  it("agents.max_concurrent: the row is in view and its field has the focus", async () => {
    if (!browser || !s) return;
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 700 },
      reducedMotion: "reduce",
    });
    await signIn(ctx, s.stateDir, s.base);
    await seeWhatsNew(ctx, s.base);
    const p = await ctx.newPage();
    await p.goto(`${s.base}/settings?q=agents.max_concurrent`);
    await p.waitForSelector(ROW, { timeout: 20_000, state: "attached" });
    await p.waitForFunction(
      (sel) =>
        !!document.activeElement?.closest(sel) &&
        /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName),
      ROW,
      { timeout: 10_000 },
    );
    const box = await p.evaluate((sel) => {
      const r = document.activeElement!.closest(sel)!.getBoundingClientRect();
      return { y: r.y, height: r.height };
    }, ROW);
    expect(box.height).toBeGreaterThan(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(700);
    await ctx.close();
  });

  it("a plain search word focuses nothing in a row", async () => {
    if (!browser || !s) return;
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 700 },
      reducedMotion: "reduce",
    });
    await signIn(ctx, s.stateDir, s.base);
    await seeWhatsNew(ctx, s.base);
    const p = await ctx.newPage();
    await p.goto(`${s.base}/settings?q=agents`);
    await p.waitForSelector("dialog[open]", { timeout: 20_000 });
    await p.waitForSelector(
      "dialog[open] [data-setting], dialog[open] [data-entry]",
      { state: "attached", timeout: 20_000 },
    );
    expect(
      await p.evaluate(
        () => !!document.activeElement?.closest("[data-setting], [data-entry]"),
      ),
    ).toBe(false);
    await ctx.close();
  });
});
