import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page, Route } from "playwright";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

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
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/dialog.css">
<link rel="stylesheet" href="/whatsnew.css">
</head>
<body><button id="version-pill" type="button">v1.2.0</button>
<script type="module">
import { dialogHtml, mountDialog } from "/dialog.js";
import { configureWhatsNew, setEntries, openWhatsNew, closeWhatsNew } from "/whatsnew.js";
window.seen = [];
configureWhatsNew({
  lang: "en",
  reportButton: () => "",
  onClose: (v) => window.seen.push(v),
});
setEntries([
  { version: "1.2.0", date: "2026-11-22", sections: { Fixed: [{ text: "A fix" }] } },
]);
const other = mountDialog(
  dialogHtml({ kind: "panel", size: "md", id: "other", title: "Other", body: '<button type="button" id="other-go">Go</button>' }),
  { show: false, remove: false },
);
window.kit = { openWhatsNew, closeWhatsNew, showOther: () => other.show(), closeOther: () => other.close("cancel") };
window.ready = true;
</script></body></html>`;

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

type W = {
  kit: {
    openWhatsNew(): void;
    closeWhatsNew(): void;
    showOther(): void;
    closeOther(): void;
  };
  seen: unknown[];
};

const modals = (p: Page) =>
  p.evaluate(() =>
    [...document.querySelectorAll("dialog[open]")]
      .filter((d) => d.matches(":modal"))
      .map((d) => d.id),
  );
const seen = (p: Page) => p.evaluate(() => (window as unknown as W).seen);
const settle = (p: Page) =>
  p.evaluate(
    () =>
      new Promise((r) =>
        setTimeout(() => requestAnimationFrame(() => r(null)), 30),
      ),
  );
const kit = (p: Page, fn: keyof W["kit"]) =>
  p.evaluate((f) => (window as unknown as W).kit[f](), fn);

for (const engine of ENGINES)
  describe(`2185 What's new waits its turn, ${engine}`, () => {
    const skip = () => !browsers[engine];

    it("a pop-up opened while What's new is open is the only pop-up, and the version stays unseen", async () => {
      if (skip()) return;
      const p = await page(engine);
      await kit(p, "openWhatsNew");
      expect(await modals(p)).toEqual(["cl-overlay"]);
      await kit(p, "showOther");
      await settle(p);
      expect(await modals(p)).toEqual(["other"]);
      expect(await seen(p)).toEqual([]);
      await p.context().close();
    });

    it("What's new comes back once that pop-up closes, still unseen", async () => {
      if (skip()) return;
      const p = await page(engine);
      await kit(p, "openWhatsNew");
      await kit(p, "showOther");
      await settle(p);
      await kit(p, "closeOther");
      await settle(p);
      expect(await modals(p)).toEqual(["cl-overlay"]);
      expect(await seen(p)).toEqual([]);
      await kit(p, "closeWhatsNew");
      await settle(p);
      expect(await seen(p)).toEqual(["1.2.0"]);
      await p.context().close();
    });

    it("What's new asked for while a pop-up is open waits, then opens when it closes", async () => {
      if (skip()) return;
      const p = await page(engine);
      await kit(p, "showOther");
      await kit(p, "openWhatsNew");
      await settle(p);
      expect(await modals(p)).toEqual(["other"]);
      await kit(p, "closeOther");
      await settle(p);
      expect(await modals(p)).toEqual(["cl-overlay"]);
      expect(await seen(p)).toEqual([]);
      await p.context().close();
    });
  });
