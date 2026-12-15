import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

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
  s = await startAgentsPageServer({ fresh: true });
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

describe("issue 2869: Terminal and Coach match the Tabs spec", () => {
  for (const width of [1280, 390])
    it(`at ${width}px: 13px text, 12px side padding, 72px minimum, ${width === 1280 ? 36 : 44}px high, underline kept`, async () => {
      if (!browser) return;
      const ctx = await browser.newContext({
        viewport: { width, height: 800 },
      });
      const p = await ctx.newPage();
      await p.route("**/api/coach", (r) =>
        r.fulfill({
          json: {
            ok: true,
            settings: { enabled: true, findings: {} },
            report: null,
            running: false,
            progress: null,
            failed: null,
            findings: [],
            dismissed: [],
          },
        }),
      );
      await signInPage(p, s!.stateDir, s!.base, "/server-agent");
      await p.locator("#sa-tab-coach").waitFor();
      const m = await p.evaluate(() =>
        ["#sa-tab-terminal", "#sa-tab-coach"].map((q) => {
          const b = document.querySelector(q) as HTMLElement;
          const c = getComputedStyle(b);
          return {
            font: c.fontSize,
            padL: c.paddingLeft,
            padR: c.paddingRight,
            h: Math.round(b.getBoundingClientRect().height),
            w: b.getBoundingClientRect().width,
            underline: c.borderBottomWidth,
          };
        }),
      );
      for (const t of m) {
        expect(t.font).toBe("13px");
        expect(t.padL).toBe("12px");
        expect(t.padR).toBe("12px");
        expect(t.h).toBe(width === 1280 ? 36 : 44);
        expect(t.w).toBeGreaterThanOrEqual(72);
        expect(t.underline).toBe("2px");
      }
      await ctx.close();
    });
});
