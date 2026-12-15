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

const head = [
  "tokens",
  "base",
  "dialog",
  "button",
  "dialog-nav",
  "settings-shell",
  "switch",
  "setting-row",
]
  .map((c) => `<link rel="stylesheet" href="/${c}.css">`)
  .join("");
const HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">${head}
</head><body><script type="module">
import { mountSettingsShell } from "/settings-shell.js";
const toggle = (id, label, more) => ({ kind: "toggle", id, label, value: false, ...(more ? { more: true } : {}) });
const spec = () => ({
  kind: "settings", title: "Settings", base: "/", closeHref: "/", current: "server",
  panes: [
    { id: "server", title: "Server", rows: [toggle("shown", "Zebra shown"), ...Array.from({ length: 8 }, (_, i) => toggle("rare-" + i, "Zebra rare " + i, true)), toggle("shots", "Report shots")] },
    { id: "other", title: "Other", rows: [toggle("plain", "Plain"), toggle("ssh", "ssh port")] },
  ],
});
window.shell = mountSettingsShell({ kind: "settings", src: async () => spec() });
</script></body></html>`;

async function openPage(browser: Browser, width: number): Promise<Page> {
  const ctx = await browser.newContext({
    viewport: { width, height: 860 },
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const f = new URL(r.request().url()).pathname.slice(1);
    if (/^[a-z-]+\.(js|css)$/.test(f) && fs.existsSync(path.join(SRC, f)))
      return r.fulfill({
        contentType: f.endsWith(".css") ? "text/css" : "text/javascript",
        body: fs.readFileSync(path.join(SRC, f), "utf-8"),
      });
    return r.fulfill({ contentType: "text/html", body: HTML });
  });
  await p.goto(`${ORIGIN}/?settings=server`);
  await p
    .locator("[data-dn-wired] [data-dn-count]")
    .waitFor({ state: "attached", timeout: 10_000 });
  return p;
}

const rare = (p: Page) => p.locator('[data-entry="rare-7"][data-dn-row]');
const button = (p: Page) => p.locator("[data-dn-count]");

for (const engine of ["chromium", "webkit"])
  describe(`den-ui settings: More (${engine}, issue 2672)`, () => {
    it("opens and closes with its button", async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await openPage(b, 1280);
      expect(await rare(p).isVisible()).toBe(false);
      await button(p).click();
      expect(await rare(p).isVisible()).toBe(true);
      expect(await button(p).getAttribute("aria-expanded")).toBe("true");
      await button(p).click();
      expect(await rare(p).isVisible()).toBe(false);
      await p.context().close();
    }, 60_000);

    it("lists every matching row, marks those under More, and opens More on a pick", async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await openPage(b, 1280);
      await p.getByRole("searchbox").fill("zebra");
      const hits = p.locator("a[data-entry]");
      expect(await hits.count()).toBe(9);
      expect(await hits.locator("[data-dn-under]").count()).toBe(8);
      await p.locator('a[data-entry="rare-7"]').click();
      await rare(p).waitFor({ state: "visible" });
      expect(await button(p).getAttribute("aria-expanded")).toBe("true");
      await p.context().close();
    }, 60_000);

    it("puts rows that start a word with the search first, and puts the sections back after", async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await openPage(b, 1280);
      const order = () =>
        p.locator("a[data-pane]").evaluateAll((all) =>
          all.map((a) => (a as unknown as { dataset: Record<string, string> }).dataset),
        ).then((all) => all.map((d) => d.entry ?? d.pane));
      const before = await order();
      await p.getByRole("searchbox").fill("port");
      expect(await order()).toEqual(["other", "ssh", "server", "shots"]);
      await p.getByRole("searchbox").fill("");
      expect(await order()).toEqual(before);
      await p.context().close();
    }, 60_000);

    it("outlines the row a pick lands on", async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await openPage(b, 1280);
      await p.getByRole("searchbox").fill("zebra");
      await p.locator('a[data-entry="rare-7"]').click();
      await rare(p).waitFor({ state: "visible" });
      const outline = await rare(p).evaluate((el) => {
        const w = el.ownerDocument.defaultView as unknown as {
          getComputedStyle(e: unknown): { outlineStyle: string };
        };
        return w.getComputedStyle(el).outlineStyle;
      });
      expect(outline).toBe("solid");
      await p.context().close();
    }, 60_000);

    it("fits a phone without scrolling sideways", async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await openPage(b, 390);
      if (!(await button(p).isVisible()))
        await p.getByRole("link", { name: "Server", exact: true }).click();
      await button(p).click();
      expect(await rare(p).isVisible()).toBe(true);
      expect(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await p.context().close();
    }, 60_000);
  });
