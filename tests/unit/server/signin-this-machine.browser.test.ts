import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as path from "path";
import type { Browser, Page } from "playwright";
import {
  removeFrameTmp,
  startFrameServer,
  type FrameServer,
} from "./helpers/error-frame-server.js";
import { enText } from "./helpers/en-catalog.js";
import { signInPage } from "./helpers/signed-in.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let s: FrameServer | null = null;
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
  s = await startFrameServer({ prefix: "den-signin-here-" });
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [s],
    after: () => removeFrameTmp(s),
  });
});

function write(p: Page): Promise<string> {
  return p.evaluate(() =>
    (
      window as unknown as {
        denShell: { api(m: string, u: string, b: unknown): Promise<unknown> };
      }
    ).denShell
      .api("POST", "/api/notifications/read", { all: true })
      .then(
        () => "ok",
        (e: { status?: number }) => String(e?.status),
      ),
  );
}

const signedIn = (p: Page) =>
  p.evaluate(() =>
    fetch("/api/session", { cache: "no-store" })
      .then((r) => r.json())
      .then((b: { signedIn?: boolean }) => b.signedIn === true),
  );

describe("sign-in on this machine too", () => {
  it("the one-time link signs the browser in; the page works; a reload keeps the session", async () => {
    if (!browser) return;
    const context = await browser.newContext();
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(String(e)));
    const asked: string[] = [];
    page.on("request", (r) => {
      const u = new URL(r.url());
      asked.push(u.pathname + u.search);
    });
    await signInPage(page, path.join(s!.tmp, "den-home"), s!.base, "/settings");
    await page.waitForURL(`${s!.base}/?settings=general`);
    await page.waitForFunction(() => "denShell" in window);
    expect(
      await page.evaluate(() => localStorage.getItem("den.approveKey")),
    ).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(asked.filter((u) => /ak(=|%3D)/i.test(u))).toEqual([]);
    expect(await signedIn(page)).toBe(true);
    expect(await write(page)).toBe("ok");
    expect(await page.locator('[data-banner="signin"]').count()).toBe(0);
    await page.reload();
    await page.waitForFunction(() => "denShell" in window);
    expect(await signedIn(page)).toBe(true);
    expect(await write(page)).toBe("ok");
    await context.close();
  }, 60_000);

  it("never signed in: the page reads, says so in one line with Sign in, and a write is refused", async () => {
    if (!browser) return;
    const context = await browser.newContext();
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(String(e)));
    expect((await page.goto(`${s!.base}/settings`))?.status()).toBe(200);
    await page.waitForFunction(() => "denShell" in window);
    const line = page.locator('[data-banner="signin"]');
    await line.waitFor({ timeout: 15_000 });
    expect(await line.textContent()).toContain(enText("shell.signin.line"));
    expect(await signedIn(page)).toBe(false);
    expect(await write(page)).toBe("401");
    await line.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/\/signin\?next=%2F%3Fsettings%3Dgeneral$/);
    expect(await page.textContent("#den-signin-where")).toContain(
      "runs on this computer",
    );
    await context.close();
  }, 60_000);

  it("raised no page errors", () => {
    expect(errors).toEqual([]);
  });
});
