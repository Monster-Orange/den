import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { openSettingRow, pressFooterSave } from "./helpers/settings-popup.js";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
let latest = "";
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
  latest =
    (
      (await (await fetch(`${s.base}/api/changelog`)).json()) as {
        version: string;
      }[]
    )[0]?.version ?? "";
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [s],
  });
});

const skip = () => !browser;

async function page(url: string): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  await ctx.addInitScript((v) => {
    try {
      for (const k of ["den-changelog-seen", "acme-changelog-seen"])
        localStorage.setItem(k, v);
    } catch {
      /* empty */
    }
  }, latest);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`${url}: ${e.message}`));
  await signInPage(p, s!.stateDir, s!.base, url);
  return p;
}

const pressed = (p: Page, row: string) =>
  p.$$eval(
    `dialog[open] [data-entry="${row}"] input[type="radio"]:checked`,
    (bs) => bs.map((b) => (b as HTMLInputElement).value),
  );

describe("Settings: the pressed button follows the save (0.4.13)", () => {
  it.each([
    ["agents.layout", "agents_layout", "focus", "tile"],
    ["editor.open", "editor_open", "none", "zed"],
  ])(
    "%s: a click moves aria-pressed at once, no reload",
    async (row, key, before, after) => {
      if (skip()) return;
      await s!.settings({ [key]: null });
      const p = await page("/");
      const box = await openSettingRow(p, s!.base, row);
      await box.locator(`input[type="radio"][value="${before}"]`).waitFor();
      expect(await pressed(p, row)).toEqual([before]);
      let navigated = false;
      p.on("framenavigated", (f) => {
        if (f === p.mainFrame()) navigated = true;
      });
      const saved = p.waitForResponse(
        (r) => r.url().includes("/api/") && r.request().method() === "POST",
      );
      await box.locator(`input[type="radio"][value="${after}"]`).click();
      await pressFooterSave(p);
      expect((await saved).ok()).toBe(true);
      await p.waitForSelector(
        `dialog[open] [data-entry="${row}"]:not([aria-busy])`,
      );
      expect(await box.locator('[role="alert"]').count()).toBe(0);
      expect(await pressed(p, row)).toEqual([after]);
      expect(navigated).toBe(false);
      await s!.settings({ [key]: null });
      await p.context().close();
    },
    60_000,
  );

  it("raised no page errors", () => {
    if (skip()) return;
    expect(errors).toEqual([]);
  });
});
