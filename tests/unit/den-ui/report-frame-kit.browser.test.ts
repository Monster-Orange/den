import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page, Route } from "playwright";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import * as strings from "../../../packages/den-ui/src/strings.js";

const { kitT } = strings as unknown as {
  kitT: (l: string, k: string, v?: object) => string;
};

const ROOT = path.join(__dirname, "../../..");
const SRC = path.join(ROOT, "packages/den-ui/src");
const LIB = path.join(ROOT, "node_modules/html-to-image/dist/html-to-image.js");
const ORIGIN = "http://report.test";
const DELAY = 0;
const browsers: Record<string, Browser> = {};

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    for (const [name, kind] of [
      ["chromium", pw.chromium],
      ["webkit", pw.webkit],
    ] as const)
      browsers[name] = await launchBrowser(kind);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: Object.values(browsers) });
}, 60_000);

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<link rel="stylesheet" href="/kit/tokens.css">
<link rel="stylesheet" href="/kit/base.css">
<link rel="stylesheet" href="/kit/dialog.css">
<style>html, body { margin: 0; height: 100%; background: rgb(0, 128, 0); }</style>
</head><body><p>A page</p>
<script type="module">
  import { configureReport, openReport } from "/kit/report.js";
  window.sent = [];
  configureReport({
    library: "/vendor/html-to-image.js",
    adapter: {
      info: () => ({ repos: [{ repo: "acme/app" }], captureSeconds: 30 }),
      send: async (r) => {
        window.sent.push({ title: r.title, shot: r.shot ? r.shot.length : 0 });
        return { status: 200, data: { url: "https://example.test/issues/1" } };
      },
    },
  });
  window.report = () => void openReport();
  window.ready = true;
</script>
</body></html>`;

const TYPES: Record<string, string> = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
};

async function open(
  b: Browser,
  o: { width?: number; height?: number; fail?: boolean } = {},
): Promise<Page> {
  const ctx = await b.newContext({
    viewport: { width: o.width ?? 1280, height: o.height ?? 800 },
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/")
      return r.fulfill({ contentType: "text/html", body: PAGE });
    if (u.pathname === "/vendor/html-to-image.js") {
      if (o.fail) return r.fulfill({ status: 404, body: "" });
      await new Promise((res) => setTimeout(res, DELAY));
      return r
        .fulfill({ contentType: "text/javascript", body: fs.readFileSync(LIB) })
        .catch(() => undefined);
    }
    const file = path.join(SRC, u.pathname.replace(/^\/kit\//, ""));
    if (u.pathname.startsWith("/kit/") && fs.existsSync(file))
      return r.fulfill({
        contentType: TYPES[path.extname(file)] ?? "text/plain",
        body: fs.readFileSync(file),
      });
    return r.fulfill({ status: 404, body: "" });
  });
  await p.goto(`${ORIGIN}/`);
  await p.waitForFunction(() => (window as { ready?: boolean }).ready === true);
  return p;
}

async function report(p: Page) {
  await p.evaluate(() =>
    (window as unknown as { report: () => void }).report(),
  );
  await p.waitForSelector("dialog[open]", { timeout: 1_000 });
}


const frame = (p: Page, act: string) =>
  p.evaluate((act) => {
    const d = document.querySelector("dialog[open]")!;
    const h = d.querySelector("h2")!;
    const x = d.querySelector('button[aria-label="Close"]');
    const pri = d.querySelector(`[data-act="${act}"]`);
    const foot = pri?.parentElement;
    const btns = foot ? [...foot.querySelectorAll("button, a")] : [];
    const r = (e: Element) => e.getBoundingClientRect();
    const dr = r(d);
    return {
      xOnTitleRow: !!x && Math.abs(r(x).top + r(x).height / 2 - (r(h).top + r(h).height / 2)) < 6 && r(x).left > r(h).right,
      footBelowBody: foot?.parentElement === d,
      allOnScreen: btns.length > 0 && btns.every((b) => r(b).bottom <= innerHeight && r(b).top >= 0 && r(b).bottom <= dr.bottom + 1),
      primaryLast: btns.at(-1) === pri,
      endAligned: !!foot && Math.abs(r(btns.at(-1)!).right - (r(foot).right - parseFloat(getComputedStyle(foot).paddingRight))) < 2,
      fitsWindow: dr.bottom <= innerHeight && dr.top >= 0,
    };
  }, act);

const ALL = { xOnTitleRow: true, footBelowBody: true, allOnScreen: true, primaryLast: true, endAligned: true, fitsWindow: true };

for (const name of ["chromium", "webkit"])
  describe(`Report on the kit frame (${name})`, () => {
    const b = () => browsers[name]!;
    for (const [width, height] of [[1280, 800], [390, 844], [1280, 560]] as const)
      it(`at ${width}x${height}: a header with ✕, and every step's buttons in a footer that stays on screen, primary last`, async () => {
        if (!b()) return;
        const p = await open(b(), { width, height });
        try {
          await report(p);
          await p.waitForSelector("canvas[data-shot]", { timeout: 30_000 });
          expect(await frame(p, "next")).toEqual(ALL);
          await p.fill('[data-f="title"]', "Slow page");
          await p.click('[data-act="next"]');
          await p.waitForSelector('[data-act="review"]');
          expect(await frame(p, "review")).toEqual(ALL);
          await p.click('[data-act="review"]');
          await p.waitForSelector('[data-act="send"]');
          expect(await frame(p, "send")).toEqual(ALL);
        } finally {
          await p.context().close();
        }
      }, 90_000);

    it("✕ closes it like Esc", async () => {
      if (!b()) return;
      const p = await open(b());
      try {
        await report(p);
        await p.getByRole("button", { name: "Close" }).click();
        await p.waitForSelector("dialog[open]", { state: "detached", timeout: 3_000 }).catch(() => undefined);
        expect(await p.locator("dialog[open]").count()).toBe(0);
      } finally {
        await p.context().close();
      }
    }, 30_000);
  });
