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
<link rel="stylesheet" href="/tokens.css"><link rel="stylesheet" href="/base.css">
<link rel="stylesheet" href="/button.css"><link rel="stylesheet" href="/dialog.css">
</head><body>
<script type="module">
import { dialogHtml, dialogWord } from "/dialog.js";
window.closeWord = dialogWord("close");
window.openPanel = () => {
  document.body.insertAdjacentHTML(
    "beforeend",
    dialogHtml({ kind: "panel", id: "p1", title: "Service", body: "<p>Body</p>" }),
  );
  const d = document.getElementById("p1");
  window.closedWith = null;
  d.addEventListener("close", () => (window.closedWith = d.returnValue));
  d.showModal();
};
window.ready = true;
</script></body></html>`;

type W = Window & {
  ready?: boolean;
  closeWord: string;
  openPanel: () => void;
  closedWith: string | null;
};

async function openPage(b: Browser, phone: boolean): Promise<Page> {
  const ctx = await b.newContext({
    viewport: phone ? { width: 390, height: 800 } : { width: 1280, height: 800 },
    hasTouch: phone,
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/")
      return r.fulfill({ contentType: "text/html", body: PAGE });
    const f = u.pathname.slice(1);
    if (/^[a-z-]+\.(js|css)$/.test(f) && fs.existsSync(path.join(SRC, f)))
      return r.fulfill({
        contentType: f.endsWith(".css") ? "text/css" : "text/javascript",
        body: fs.readFileSync(path.join(SRC, f), "utf-8"),
      });
    return r.fulfill({ status: 404, body: "" });
  });
  await p.goto(`${ORIGIN}/`);
  await p.waitForFunction(() => (window as unknown as W).ready === true);
  await p.evaluate(() => (window as unknown as W).openPanel());
  return p;
}

const xButton = (p: Page) => p.locator('#p1 [data-dk="close"]');

describe.each(["chromium", "webkit"])(
  "issue 2057: the kit dialog's header ✕ (%s)",
  (name) => {
    const skip = () => !browsers[name];

    it("is a ✕ named Close by its accessible name", async () => {
      if (skip()) return;
      const p = await openPage(browsers[name], false);
      const word = await p.evaluate(() => (window as unknown as W).closeWord);
      await expect(
        p.getByRole("button", { name: word, exact: true }).count(),
      ).resolves.toBe(1);
      expect((await xButton(p).innerText()).trim()).toBe("✕");
      await p.context().close();
    });

    it("measures 36 × 36 on a desktop", async () => {
      if (skip()) return;
      const p = await openPage(browsers[name], false);
      const box = await xButton(p).boundingBox();
      expect([Math.round(box!.width), Math.round(box!.height)]).toEqual([36, 36]);
      await p.context().close();
    });

    it("measures 44 × 44 on a phone-sized screen", async () => {
      if (skip()) return;
      const p = await openPage(browsers[name], true);
      const box = await xButton(p).boundingBox();
      expect([Math.round(box!.width), Math.round(box!.height)]).toEqual([44, 44]);
      await p.context().close();
    });

    it("a click closes it with the value close; Esc closes it too", async () => {
      if (skip()) return;
      const p = await openPage(browsers[name], false);
      await xButton(p).click();
      await p.waitForFunction(() => (window as unknown as W).closedWith !== null);
      expect(await p.evaluate(() => (window as unknown as W).closedWith)).toBe(
        "close",
      );
      await p.evaluate(() => {
        document.getElementById("p1")?.remove();
        (window as unknown as W).openPanel();
      });
      await p.keyboard.press("Escape");
      await p.waitForFunction(() => (window as unknown as W).closedWith !== null);
      expect(
        await p.evaluate(() =>
          (document.getElementById("p1") as HTMLDialogElement).open,
        ),
      ).toBe(false);
      await p.context().close();
    });
  },
);
