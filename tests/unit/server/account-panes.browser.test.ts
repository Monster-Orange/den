import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as path from "path";
import type { Browser } from "playwright";
import {
  removeFrameTmp,
  startFrameServer,
  type FrameServer,
} from "./helpers/error-frame-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";

let s: FrameServer | null = null;
let browser: Browser | null = null;

const DIALOG = 'dialog[data-dn-param="account"]';

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startFrameServer({ prefix: "den-acct-panes-" });
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [s],
    after: () => removeFrameTmp(s),
  });
});

describe("the Account pop-up's panes", () => {
  it("lists all four panes and fills Profile from the session", async () => {
    if (!browser) return;
    const context = await browser.newContext();
    await signIn(context, path.join(s!.tmp, "den-home"), s!.base);
    const page = await context.newPage();
    const asked: string[] = [];
    page.on("request", (r) => asked.push(new URL(r.url()).pathname));
    await page.goto(`${s!.base}/?account=profile`);
    await page.waitForSelector(`${DIALOG}[open]`);
    const panes = await page.$$eval(`${DIALOG} section[data-dn-pane]`, (els) =>
      els.map((e) => e.getAttribute("data-dn-pane")),
    );
    expect(panes).toEqual(["profile", "access", "devices", "notifications"]);
    await page.waitForSelector(
      `${DIALOG} section[data-dn-pane="profile"] [data-acct-rows]`,
    );
    expect(asked).toContain("/account-panes.js");
    await context.close();
  }, 60_000);

  it("each pane has its one line under its title, and Profile's labels sit in a 180px column", async () => {
    if (!browser) return;
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
    });
    await signIn(context, path.join(s!.tmp, "den-home"), s!.base);
    const page = await context.newPage();
    await page.goto(`${s!.base}/?account=profile`);
    await page.waitForSelector(`${DIALOG}[open]`);
    const lines = await page.$$eval(
      `${DIALOG} section[data-dn-pane] > header > p`,
      (els) =>
        els.map((e) => {
          const id = e.closest("section")!.getAttribute("data-dn-pane")!;
          const t = (
            window as unknown as { denShell: { t(k: string): string } }
          ).denShell.t;
          const key = `acd.${id}D`;
          return [id, e.textContent, t(key) !== key ? t(key) : null];
        }),
    );
    expect(lines.map((l) => l[0])).toEqual([
      "profile",
      "access",
      "devices",
      "notifications",
    ]);
    for (const [id, text, want] of lines)
      expect([id, want !== null, text]).toEqual([id, true, want]);
    await page.waitForSelector(
      `${DIALOG} section[data-dn-pane="profile"] [data-setting="cli.signin"] [id^="l-"]`,
    );
    const widths = await page.$eval(
      `${DIALOG} section[data-dn-pane="profile"]`,
      (sec) => {
        const body = sec.querySelector("header")!.nextElementSibling!;
        const kv = body.firstElementChild!.firstElementChild!;
        const row = sec.querySelector(
          '[data-setting="cli.signin"] [id^="l-"]',
        )!;
        return [kv, row].map((el) => el.getBoundingClientRect().width);
      },
    );
    expect(widths.map(Math.round)).toEqual([180, 180]);
    await context.close();
  }, 60_000);
});
