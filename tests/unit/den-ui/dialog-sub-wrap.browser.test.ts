import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Route } from "playwright";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const SRC = path.join(__dirname, "../../../packages/den-ui/src");
const ORIGIN = "http://kit.test";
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

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="/tokens.css"><link rel="stylesheet" href="/base.css">
<link rel="stylesheet" href="/button.css"><link rel="stylesheet" href="/dialog.css"></head><body>
<script type="module">
import { dialogHtml } from "/dialog.js";
document.body.insertAdjacentHTML("beforeend", dialogHtml({ kind: "panel", title: "Add related", subtitle: "to Settings map v5: Company, All projects and the project, with every personal row" }));
document.querySelector("dialog").showModal();
window.ready = true;
</script></body></html>`;

async function measure(browser: Browser, width: number) {
  const ctx = await browser.newContext({ viewport: { width, height: 800 } });
  const p = await ctx.newPage();
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const f = new URL(r.request().url()).pathname.slice(1);
    if (!f) return r.fulfill({ contentType: "text/html", body: PAGE });
    if (/^[a-z-]+\.(js|css)$/.test(f) && fs.existsSync(path.join(SRC, f)))
      return r.fulfill({ contentType: f.endsWith(".css") ? "text/css" : "text/javascript", body: fs.readFileSync(path.join(SRC, f), "utf-8") });
    return r.fulfill({ status: 404, body: "" });
  });
  await p.goto(`${ORIGIN}/`);
  await p.waitForFunction(() => (window as { ready?: boolean }).ready === true, null, { timeout: 10_000 });
  const m = await p.evaluate(() => {
    const r = (s: string) => (document.querySelector(s) as HTMLElement).getBoundingClientRect();
    const h = document.getElementById("dk-dlg-h") as HTMLElement;
    const hd = h.parentElement!.getBoundingClientRect();
    return {
      titleLines: r("#dk-dlg-h").height < parseFloat(getComputedStyle(h).fontSize) * 1.9 ? 1 : 2,
      subBelowTitle: r("#dk-dlg-sub").top >= r("#dk-dlg-h").bottom - 1,
      subFullWidth: r("#dk-dlg-sub").width >= hd.width * 0.8,
      closeTopRight: r('[data-dk="close"]').top < r("#dk-dlg-sub").top && r('[data-dk="close"]').right >= hd.right - 32,
      shown: hd.width > 0,
      subBeside: Math.abs(r("#dk-dlg-sub").top - r("#dk-dlg-h").top) < 4,
    };
  });
  await ctx.close();
  return m;
}

for (const engine of ["chromium", "webkit"])
  describe(`den-ui dialog header with a long subtitle (${engine})`, () => {
    const skip = () => !browsers[engine];
    it("at 390 px the subtitle drops under the title and Close stays top right", async () => {
      if (skip()) return;
      const m = await measure(browsers[engine]!, 390);
      expect(m.shown).toBe(true);
      expect(m.titleLines).toBe(1);
      expect(m.subBelowTitle).toBe(true);
      expect(m.subFullWidth).toBe(true);
      expect(m.closeTopRight).toBe(true);
    });
    it("on a wide screen the subtitle stays beside the title", async () => {
      if (skip()) return;
      expect((await measure(browsers[engine]!, 1280)).subBeside).toBe(true);
    });
  });
