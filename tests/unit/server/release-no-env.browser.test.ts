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

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startFrameServer({ prefix: "den-rel-noenv-" });
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [s],
    after: () => removeFrameTmp(s),
  });
});

describe("the Release page with environments: [local] only", () => {
  it("never requests status for env=undefined, and gets no 400", async () => {
    if (!browser) return;
    const context = await browser.newContext();
    await signIn(context, path.join(s!.tmp, "den-home"), s!.base);
    const page = await context.newPage();
    const asked: string[] = [];
    const bad: string[] = [];
    page.on("response", (r) => {
      const u = new URL(r.url());
      if (u.pathname === "/api/release/status") asked.push(u.search);
      if (u.pathname.startsWith("/api/") && r.status() === 400)
        bad.push(u.pathname + u.search);
    });
    await page.goto(`${s!.base}/release`);
    await page.waitForSelector(".den-top");
    await page.waitForTimeout(1_500);
    expect(asked.filter((q) => /env=(undefined|null|)(&|$)/.test(q))).toEqual(
      [],
    );
    expect(bad).toEqual([]);
    await context.close();
  }, 60_000);
});
