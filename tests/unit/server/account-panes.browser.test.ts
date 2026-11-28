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
});
