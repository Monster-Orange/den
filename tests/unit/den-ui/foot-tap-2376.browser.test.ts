import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Route } from "playwright";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const SRC = path.join(__dirname, "../../../packages/den-ui/src");
const ORIGIN = "http://kit.test";
const TYPES: Record<string, string> = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html" };
let browser: Browser | null = null;

const REPORT = '<button type="button" class="den-btn">Report</button>';
const ACTIONS = [{ label: "Save", value: "ok", kind: "primary" }, { label: "Cancel", value: "cancel" }];
const load = (body: string) => `(async () => {
  const { dialogFrame, dialogHtml, mountDialog } = await import("./dialog.js");
  const { openPopover } = await import("./popover.js");
  ${body}
})()`;
const MAKE = {
  "plain-confirm": load(`const t = document.createElement("template");
    t.innerHTML = dialogHtml({ title: "Delete?", report: ${JSON.stringify(REPORT)}, actions: ${JSON.stringify(ACTIONS)} });
    mountDialog(t.content.firstElementChild).show();`),
  popover: load(`openPopover(document.body.querySelector("button"), { label: "Share",
    content: '<div class="dk-ft">' + ${JSON.stringify(REPORT)} + '<button type="button" class="den-btn">Close</button></div>' });`),
  bottom: load(`mountDialog(dialogFrame({ title: "Allow?", className: "dk-bottom", report: ${JSON.stringify(REPORT)}, actions: ${JSON.stringify(ACTIONS)} })).show();`),
};

beforeAll(async () => {
  try {
    const { webkit } = await import("playwright");
    browser = await launchBrowser(webkit);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser] });
}, 60_000);

type Made = "plain-confirm" | "popover" | "bottom";

async function footHeights(which: string, width: number, made?: Made) {
  const ctx = await browser!.newContext({
    viewport: { width, height: 800 },
    reducedMotion: "reduce",
    ...(made === "bottom" ? { hasTouch: true, isMobile: true } : {}),
  });
  const p = await ctx.newPage();
  await p.route(`${ORIGIN}/**`, (r: Route) => {
    const f = path.join(SRC, new URL(r.request().url()).pathname.replace(/^\/kit\//, ""));
    return fs.existsSync(f) ? r.fulfill({ contentType: TYPES[path.extname(f)] ?? "text/plain", body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: "" });
  });
  await p.goto(made ? `${ORIGIN}/kit/popups.html` : `${ORIGIN}/kit/popups.html?open=${which}`);
  if (made) await p.evaluate(MAKE[made]);
  await p.locator("dialog[open], .den-popover").first().waitFor();
  const got = await p.evaluate(() =>
    [...document.querySelectorAll("dialog[open] .dk-ft .den-btn, .den-popover .dk-ft .den-btn")]
      .map((b) => Math.round(b.getBoundingClientRect().height))
      .filter((h) => h > 0),
  );
  await ctx.close();
  return got;
}

describe("issue 2376: a dialog's foot buttons are 44px tall on a phone (webkit)", () => {
  for (const which of ["confirm", "form", "long", "settings"]) {
    it(`${which} at 390: every foot button is at least 44px`, async () => {
      if (!browser) return;
      const heights = await footHeights(which, 390);
      expect(heights.length).toBeGreaterThan(0);
      expect(heights.filter((h) => h < 44)).toEqual([]);
    });

    it(`${which} at 1280: foot buttons stay under 44px`, async () => {
      if (!browser) return;
      const heights = await footHeights(which, 1280);
      expect(heights.filter((h) => h >= 44)).toEqual([]);
    });
  }

  for (const made of ["plain-confirm", "popover"] as const)
    it(`${made} at 390: every foot button is at least 44px`, async () => {
      if (!browser) return;
      const heights = await footHeights(made, 390, made);
      expect(heights.length).toBeGreaterThan(1);
      expect(heights.filter((h) => h < 44)).toEqual([]);
    });

  it("the bottom sheet at 390 keeps its 32px foot", async () => {
    if (!browser) return;
    const heights = await footHeights("bottom", 390, "bottom");
    expect(heights.length).toBeGreaterThan(1);
    expect(heights.filter((h) => h !== 32)).toEqual([]);
  });
});
