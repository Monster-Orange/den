import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page, Route } from "playwright";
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

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${["tokens", "base", "dialog", "button", "dialog-nav", "settings-shell", "switch", "setting-row"].map((c) => `<link rel="stylesheet" href="/${c}.css">`).join("")}
</head><body>
<script type="module">
import { mountSettingsShell } from "/settings-shell.js";
const rows = Array.from({ length: 40 }, (_, i) => ({ kind: "text", id: "r" + i, label: "Row " + i, value: "" }));
rows.push({ kind: "form", id: "last", label: "Last", action: "", rows: [{ kind: "text", id: "last.v", label: "Value", value: "" }], submit: "Save" });
const spec = { kind: "settings", title: "Settings", base: "/", closeHref: "/", current: "keep", panes: [{ id: "keep", title: "Keep", rows }] };
window.shell = mountSettingsShell({ kind: "settings", src: async () => spec });
window.scrolled = [];
document.addEventListener("scroll", (e) => {
  const t = e.target;
  if (t instanceof Element && !t.classList.contains("dn-panes")) window.scrolled.push(t.tagName.toLowerCase() + "." + [...t.classList].join(".") + "=" + t.scrollTop);
  else if (t === document) window.scrolled.push("page=" + document.scrollingElement.scrollTop);
}, true);
window.intoView = 0;
const own = Element.prototype.scrollIntoView;
Element.prototype.scrollIntoView = function (...a) {
  if (this.closest("dialog")) window.intoView++;
  return own.apply(this, a);
};
window.go = (entry) => window.shell.open("keep", { entry });
</script></body></html>`;

async function openPage(browser: Browser, width: number, height: number): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
  const p = await ctx.newPage();
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const f = new URL(r.request().url()).pathname.slice(1);
    if (/^[a-z-]+\.(js|css)$/.test(f) && fs.existsSync(path.join(SRC, f)))
      return r.fulfill({ contentType: f.endsWith(".css") ? "text/css" : "text/javascript", body: fs.readFileSync(path.join(SRC, f), "utf-8") });
    return r.fulfill({ contentType: "text/html", body: PAGE });
  });
  await p.goto(`${ORIGIN}/home`);
  await p.waitForFunction(() => typeof (window as unknown as { go?: unknown }).go === "function");
  return p;
}

const moved = (p: Page) =>
  p.evaluate(() => {
    const at = document.querySelector('[data-entry="last"]');
    const out: string[] = [];
    for (let n = at?.parentElement; n; n = n.parentElement)
      if (n.scrollTop > 0 && !n.classList.contains("dn-panes")) out.push(`${n.tagName.toLowerCase()}.${[...n.classList].join(".")}=${n.scrollTop}`);
    if (document.scrollingElement && document.scrollingElement.scrollTop > 0) out.push(`page=${document.scrollingElement.scrollTop}`);
    return out;
  });

for (const engine of ["chromium", "webkit"])
  for (const [w, h] of [[1280, 800], [390, 844]] as const)
    describe(`den-ui settings: a link to a row scrolls only the pane (${engine} ${w}x${h})`, () => {
      const skip = () => !browsers[engine];

      it("the pop-up's own box never scrolls, and the row is in view", async () => {
        if (skip()) return;
        const p = await openPage(browsers[engine]!, w, h);
        await p.evaluate(() => (window as unknown as { go: (e: string) => Promise<void> }).go("last"));
        const row = p.locator('[data-entry="last"]');
        await row.waitFor({ state: "visible", timeout: 10_000 });
        await p.waitForFunction(() => document.querySelector('[data-entry="last"]')?.classList.contains("dn-flash") || document.querySelector('[data-entry="last"] input') === document.activeElement, null, { timeout: 5_000 });
        await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        expect(await moved(p)).toEqual([]);
        expect(await p.evaluate(() => (window as unknown as { scrolled: string[] }).scrolled)).toEqual([]);
        expect(await p.evaluate(() => (window as unknown as { intoView: number }).intoView)).toBe(0);
        const inView = await p.evaluate(() => {
          const r = document.querySelector('[data-entry="last"]')!.getBoundingClientRect();
          let box = document.querySelector('[data-entry="last"]')!.parentElement;
          while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
          const s = box!.getBoundingClientRect();
          return r.top >= s.top - 1 && r.bottom <= s.bottom + 1;
        });
        expect(inView).toBe(true);
        await p.context().close();
      });
    });
