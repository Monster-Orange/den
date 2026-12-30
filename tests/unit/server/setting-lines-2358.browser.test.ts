import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as os from "os";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { kitT } from "../../../packages/den-ui/src/strings.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { openSettingRow } from "./helpers/settings-popup.js";
import { signInPage } from "./helpers/signed-in.js";

const SHOTS = process.env.DEN_SHOTS;
const ROW = "cli.cli_tabs";

let s: AgentsPageServer | null = null;
let browser: Browser | null = null;

beforeAll(async () => {
  try {
    browser = await launchBrowser("chromium");
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS !== "1") throw err;
    return;
  }
  s = await startAgentsPageServer();
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: browser ? [browser] : [] });
  await s?.stop();
}, 60_000);

async function open(width: number, viewOnly = false): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width, height: 900 },
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  await p.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const st = document.createElement("style");
      st.textContent = "#cl-overlay{display:none!important}";
      document.head.appendChild(st);
    });
  });
  await signInPage(p, s!.stateDir, s!.base, "/");
  if (viewOnly)
    await p.route("**/api/session", async (route) => {
      const res = await route.fetch();
      const body = (await res.json()) as object;
      await route.fulfill({
        response: res,
        json: { ...body, view: { agent: "planner", readOnly: true } },
      });
    });
  await openSettingRow(p, s!.base, ROW);
  return p;
}

const entry = (p: Page) => p.locator(`dialog[open] [data-entry="${ROW}"]`);
const line = (p: Page) => entry(p).locator(`[id="${ROW}-meta"]`);
const shot = async (p: Page, name: string) => {
  if (!SHOTS) return;
  await line(p).scrollIntoViewIfNeeded();
  await p.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};

describe("issue 2358: Den's Settings say when a setting last changed", () => {
  it.each([1280, 390])(
    "%i: change one, and its line names the change, then and after a reload",
    async (width) => {
      if (!browser) return;
      const p = await open(width);
      const box = entry(p).locator("input");
      const before = await line(p).textContent();
      if (width === 1280) expect(before).toBe(kitT("en", "kit.setrow.never"));
      await shot(p, `${width}-before`);
      const when = async () =>
        (await line(p).locator("time").count())
          ? await line(p).locator("time").getAttribute("datetime")
          : null;
      const earlier = await when();
      await box.click();
      const footSave = p.locator('dialog[open] [data-dn-foot="save"]');
      await footSave.and(p.locator(":not([disabled])")).waitFor();
      expect(await when()).toBe(earlier);
      await footSave.click();
      await p.waitForFunction(
        ([id, was]) => {
          const t = document.getElementById(id!)?.querySelector("time");
          return !!t && t.getAttribute("datetime") !== was;
        },
        [`${ROW}-meta`, earlier],
        { timeout: 10_000 },
      );
      expect(await line(p).textContent()).toContain(
        kitT("en", "kit.setrow.lastyounow"),
      );
      expect(await line(p).textContent()).not.toContain(os.userInfo().username);
      expect(
        await p.evaluate(
          `fetch("/api/session").then((r) => r.json()).then((b) => b.me)`,
        ),
      ).toBe(os.userInfo().username);
      expect(await box.getAttribute("aria-describedby")).toContain(
        `${ROW}-meta`,
      );
      await shot(p, `${width}-after`);
      await p.reload();
      await openSettingRow(p, s!.base, ROW);
      expect(await line(p).locator("time").count()).toBe(1);
      await p.context().close();
    },
    90_000,
  );

  it.each([1280, 390])(
    "%i: a view that can't change it: the control is disabled, no Save, and the line says who can",
    async (width) => {
      if (!browser) return;
      const p = await open(width, true);
      expect(await entry(p).locator("input").isDisabled()).toBe(true);
      expect(
        await p.evaluate(
          `[...document.querySelectorAll('dialog[open] .dn-pane:not([hidden]) [data-entry] button[type="submit"]')].filter((b) => b.offsetParent).map((b) => b.closest("[data-entry]").dataset.entry)`,
        ),
      ).toEqual([]);
      expect(await line(p).textContent()).toContain(
        kitT("en", "kit.setrow.who", { who: "|" }).split("|").pop(),
      );
      await shot(p, `${width}-view`);
      await p.context().close();
    },
    90_000,
  );
});
