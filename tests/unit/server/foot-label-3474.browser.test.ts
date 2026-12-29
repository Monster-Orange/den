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
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

describe("issue 3474: the Settings dialog's foot has one label size", () => {
  for (const width of [390, 1280])
    it(`at ${width}px: Report matches Cancel and Save`, async () => {
      if (!browser) return;
      const ctx = await browser.newContext({
        viewport: { width, height: 844 },
      });
      const p = await ctx.newPage();
      await signInPage(p, s!.stateDir, s!.base, "/settings");
      const dialog = p.getByRole("dialog");
      const sizes = new Set<string>();
      for (const name of [/^Report an issue/, /^Cancel$/, /^Save$/]) {
        const b = dialog.getByRole("button", { name });
        sizes.add(await b.evaluate((e) => getComputedStyle(e).fontSize));
      }
      expect(sizes.size).toBe(1);
      await ctx.close();
    }, 60_000);
});

describe("issue 3474: Den's own confirm dialog has one label size", () => {
  for (const width of [390, 1280])
    it(`at ${width}px: Report matches Cancel and OK`, async () => {
      if (!browser) return;
      const ctx = await browser.newContext({
        viewport: { width, height: 844 },
      });
      const p = await ctx.newPage();
      await signInPage(p, s!.stateDir, s!.base, "/server-agent");
      await p.getByRole("button", { name: "Start", exact: true }).waitFor();
      await p.evaluate(`import("/page-kit/ui/dialog-den.js").then((m) => {
        void m.askConfirm({ title: "Sure?", body: "x" });
      })`);
      const dialog = p.getByRole("alertdialog");
      const sizes: string[] = [];
      for (const name of [/^Report/, /^Cancel$/, /^OK$/]) {
        const b = dialog.getByRole("button", { name });
        sizes.push(await b.evaluate((e) => getComputedStyle(e).fontSize));
      }
      expect(sizes).toEqual([sizes[1], sizes[1], sizes[1]]);
      await ctx.close();
    }, 60_000);
});

