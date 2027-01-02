import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page, Route } from "playwright";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { byRole } from "../helpers/find.js";
import { en } from "../../../packages/den-ui/src/strings-en.js";

const LOADING = en["kit.dn.loading"];
const NONE = en["kit.whatsnew.none"];
const SRC = path.join(__dirname, "../../../packages/den-ui/src");
const ORIGIN = "http://kit.test";
const ENGINES = ["chromium", "webkit"] as const;
const browsers: Partial<Record<(typeof ENGINES)[number], Browser>> = {};

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    for (const name of ENGINES) browsers[name] = await launchBrowser(pw[name]);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
}, 120_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: Object.values(browsers) });
});

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<link rel="stylesheet" href="/dialog.css">
<link rel="stylesheet" href="/whatsnew.css">
</head>
<body><button id="version-pill" type="button">v1.2.0</button>
<script type="module">
import { configureWhatsNew, loadWhatsNew, openWhatsNew, closeWhatsNew } from "/whatsnew.js";
window.asked = 0;
configureWhatsNew({
  lang: "en",
  reportButton: () => "",
  changelog: () => {
    window.asked++;
    return new Promise((ok, no) => {
      window.arrive = ok;
      window.fail = () => no(new Error("down"));
    });
  },
});
document.getElementById("version-pill").addEventListener("click", openWhatsNew);
window.kit = { loadWhatsNew: () => void loadWhatsNew(), closeWhatsNew };
window.ready = true;
</script></body></html>`;

const NOTES = [
  {
    version: "1.2.0",
    date: "2026-11-22",
    sections: { Fixed: [{ text: "A fix" }] },
  },
  {
    version: "1.1.0",
    date: "2026-11-20",
    sections: { Fixed: [{ text: "An older fix" }] },
  },
];

type W = {
  asked: number;
  arrive(list: unknown[]): void;
  fail(): void;
  kit: { loadWhatsNew(): void; closeWhatsNew(): void };
};

async function page(engine: (typeof ENGINES)[number]): Promise<Page> {
  const ctx = await browsers[engine]!.newContext({
    viewport: { width: 1280, height: 800 },
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/")
      return r.fulfill({ contentType: "text/html", body: PAGE });
    const f = path.join(SRC, path.basename(u.pathname));
    const type = u.pathname.endsWith(".js")
      ? "text/javascript"
      : u.pathname.endsWith(".css")
        ? "text/css"
        : "";
    if (type && fs.existsSync(f))
      return r.fulfill({
        contentType: type,
        body: fs.readFileSync(f, "utf-8"),
      });
    return r.fulfill({ status: 404, body: "" });
  });
  await p.goto(`${ORIGIN}/`);
  await p.waitForFunction(
    () => (window as unknown as { ready?: boolean }).ready,
  );
  return p;
}

const body = (p: Page) => p.locator("#cl-body").innerText();
const load = (p: Page) =>
  p.evaluate(() => (window as unknown as W).kit.loadWhatsNew());
const arrive = (p: Page, list: unknown[]) =>
  p.evaluate((l) => (window as unknown as W).arrive(l), list);

for (const engine of ENGINES)
  describe(`3637 What's new opened before its notes arrive, ${engine}`, () => {
    const skip = () => !browsers[engine];

    it("says it is loading, then shows the notes by itself", async () => {
      if (skip()) return;
      const p = await page(engine);
      await load(p);
      await p.click("#version-pill");
      expect(await body(p)).toBe(LOADING);
      await arrive(p, NOTES);
      await byRole(p, "heading", "v1.2.0").waitFor({ timeout: 5_000 });
      expect(await body(p)).toContain(NOTES[0].sections.Fixed[0].text);
      expect(await body(p)).not.toContain(LOADING);
      expect(await p.locator("#cl-more").isVisible()).toBe(true);
      await p.context().close();
    });

    it("says there are none only once the load has ended with none", async () => {
      if (skip()) return;
      const p = await page(engine);
      await load(p);
      await p.click("#version-pill");
      expect(await body(p)).not.toContain(NONE);
      await arrive(p, []);
      await p.getByText(NONE).waitFor({ timeout: 5_000 });
      await p.context().close();
    });

    it("doesn't stay on loading when the load fails", async () => {
      if (skip()) return;
      const p = await page(engine);
      await load(p);
      await p.click("#version-pill");
      expect(await body(p)).toBe(LOADING);
      await p.evaluate(() => (window as unknown as W).fail());
      await p.getByText(NONE).waitFor({ timeout: 5_000 });
      await p.context().close();
    });

    it("opened before any load, asks for the notes once and shows them", async () => {
      if (skip()) return;
      const p = await page(engine);
      await p.click("#version-pill");
      expect(await body(p)).toBe(LOADING);
      const asked = () => p.evaluate(() => (window as unknown as W).asked);
      expect(await asked()).toBe(1);
      await load(p);
      expect(await asked()).toBe(1);
      await arrive(p, NOTES);
      await byRole(p, "heading", "v1.2.0").waitFor({ timeout: 5_000 });
      await p.context().close();
    });
  });
