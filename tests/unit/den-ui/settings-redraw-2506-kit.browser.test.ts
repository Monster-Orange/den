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
<a id="open" data-nav="settings" href="/home?settings=general">open</a>
<script type="module">
import { mountSettingsShell } from "/settings-shell.js";
window.drawn = 0;
const spec = () => {
  const n = ++window.drawn;
  const note = (i) => ({ kind: "note", id: "n" + i, html: '<p data-of="' + n + '">row</p>' });
  return {
    kind: "settings", title: "Settings", base: "/", closeHref: "/", current: "general",
    nav: { levels: [{ id: "l", label: "This", panes: [{ id: "general", title: "General" }] }] },
    panes: [{ id: "general", title: "General", rows: [
      ...Array.from({ length: 30 }, (_, i) => note(i)),
      { kind: "action", id: "act", label: "Act", buttons: [{ label: "Read", action: "act|read" }] },
      ...Array.from({ length: 30 }, (_, i) => note(i + 30)),
    ] }],
  };
};
window.shell = mountSettingsShell({ kind: "settings", src: async () => spec() });
document.addEventListener("dn:action", async () => {
  window.shell.reset();
  await window.shell.open("general", { push: false });
  window.redrawn = true;
});
window.slides = 0;
document.addEventListener("animationstart", (e) => { if (e.animationName === "dn-in") window.slides++; }, true);
window.ready = true;
</script></body></html>`;

type W = {
  ready: boolean;
  redrawn: boolean;
  slides: number;
  kept: Element;
};

async function openPage(browser: Browser, width: number): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width, height: 844 } });
  const p = await ctx.newPage();
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const f = new URL(r.request().url()).pathname.slice(1);
    if (/^[a-z-]+\.(js|css)$/.test(f) && fs.existsSync(path.join(SRC, f)))
      return r.fulfill({
        contentType: f.endsWith(".css") ? "text/css" : "text/javascript",
        body: fs.readFileSync(path.join(SRC, f), "utf-8"),
      });
    return r.fulfill({ contentType: "text/html", body: PAGE });
  });
  await p.goto(`${ORIGIN}/home`);
  await p.waitForFunction(() => (window as unknown as W).ready);
  return p;
}

const still = (p: Page) =>
  p.evaluate(async () => {
    await Promise.allSettled(document.getAnimations().map((a) => a.finished));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });

const CASES: [string, number][] = [
  ["chromium", 390],
  ["chromium", 1280],
  ["webkit", 390],
  ["webkit", 1280],
];

describe.each(CASES)(
  "an action redraws the open Settings dialog in place (issue 2506, %s %i px)",
  (engine, width) => {
    it("keeps the element, focus, scroll and history, and slides nothing in", async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await openPage(b, width);
      try {
        await p.locator("#open").click();
        const act = p.locator('dialog[open] [data-dn-action="act|read"]');
        await act.waitFor();
        await act.scrollIntoViewIfNeeded();
        await still(p);
        await act.focus();
        const read = () =>
          p.evaluate(() => {
            const d = document.querySelector("dialog[open]")!;
            const a = document.activeElement as HTMLElement | null;
            return {
              same: d === (window as unknown as W).kept,
              focus: a?.dataset.dnAction ?? null,
              top: Math.round(
                d.querySelector('[data-dn-action="act|read"]')!.getBoundingClientRect().top,
              ),
              history: history.length,
              busy: d.getAttribute("aria-busy"),
            };
          });
        await p.evaluate(() => {
          (window as unknown as W).kept = document.querySelector("dialog[open]")!;
          (window as unknown as W).slides = 0;
        });
        const before = await read();
        await p.keyboard.press("Enter");
        await p.waitForFunction(() => (window as unknown as W).redrawn);
        await p.locator('dialog[open] [data-of="2"]').first().waitFor({ state: "attached" });
        await still(p);
        expect(await read()).toEqual(before);
        expect(await p.evaluate(() => (window as unknown as W).slides)).toBe(0);
      } finally {
        await p.context().close();
      }
    });
  },
);
