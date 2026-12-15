import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const SRC = path.join(__dirname, "../../../packages/den-ui/src");
const ORIGIN = "http://kit.test";
let browser: Browser | null = null;

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser] });
});

const PAGE = `<!doctype html><meta charset="utf-8">
<input id="field"><dialog id="dlg"><p>x</p></dialog><main id="doc">doc</main>
<script type="module">
import { fullWindow } from "/full-window.js";
window.shown = [];
window.there = !location.search.includes("empty");
window.full = fullWindow({
  attr: "data-full",
  store: "kit.full",
  available: () => window.there,
  onShow: (v) => window.shown.push(v),
});
window.full.sync();
window.ready = true;
</script>`;

async function page(query = ""): Promise<Page> {
  const ctx = await browser!.newContext();
  await ctx.route(`${ORIGIN}/**`, async (route) => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (!name) return route.fulfill({ contentType: "text/html", body: PAGE });
    const file = path.join(SRC, path.basename(name));
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: "" });
    return route.fulfill({
      contentType: "text/javascript",
      body: fs.readFileSync(file, "utf8"),
    });
  });
  const p = await ctx.newPage();
  await ready(p, query);
  return p;
}

async function ready(p: Page, query = ""): Promise<void> {
  await p.goto(`${ORIGIN}/${query}`);
  await p.waitForFunction(() => (window as any).ready, null, {
    timeout: 10_000,
  });
}

const full = (p: Page) =>
  p.evaluate(() => document.documentElement.hasAttribute("data-full"));
const param = (p: Page) =>
  p.evaluate(() => new URLSearchParams(location.search).get("focus"));
const until = (p: Page, v: boolean) =>
  p.waitForFunction(
    (want) => document.documentElement.hasAttribute("data-full") === want,
    v,
    { timeout: 5_000 },
  );

describe("den-ui full window", () => {
  it("F enters with ?focus=1, Esc and Back leave, and the host hears each change", async () => {
    if (!browser) return;
    const p = await page();
    await p.keyboard.press("f");
    await until(p, true);
    expect(await param(p)).toBe("1");
    await p.keyboard.press("Escape");
    await until(p, false);
    expect(await param(p)).toBeNull();
    await p.keyboard.press("F");
    await until(p, true);
    await p.goBack();
    await until(p, false);
    expect(await p.evaluate(() => (window as any).shown)).toEqual([
      true,
      false,
      true,
      false,
    ]);
    await p.context().close();
  }, 60_000);

  it("keys are left to a text field and to an open dialog", async () => {
    if (!browser) return;
    const p = await page();
    await p.locator("#field").press("f");
    expect(await p.locator("#field").inputValue()).toBe("f");
    expect(await full(p)).toBe(false);
    await p.evaluate(() => {
      (document.activeElement as HTMLElement).blur();
      (document.getElementById("dlg") as HTMLDialogElement).showModal();
      (document.activeElement as HTMLElement).blur();
    });
    await p.keyboard.press("f");
    expect(await full(p)).toBe(false);
    await p.context().close();
  }, 60_000);

  it("it is remembered, ?focus=1 opens it, and with nothing to fill it stays off", async () => {
    if (!browser) return;
    const p = await page("?focus=1");
    await until(p, true);
    await ready(p);
    await until(p, true);
    await p.evaluate(() => (window as any).full.set(false));
    await until(p, false);
    await ready(p);
    expect(await full(p)).toBe(false);
    await ready(p, "?empty&focus=1");
    expect(await full(p)).toBe(false);
    await p.keyboard.press("f");
    expect(await full(p)).toBe(false);
    await p.context().close();
  }, 60_000);
});
