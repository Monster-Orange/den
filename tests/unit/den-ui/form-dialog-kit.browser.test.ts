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

const CSS = ["tokens", "base", "dialog", "button", "dialog-nav", "settings-shell", "switch", "setting-row"];
const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${CSS.map((c) => `<link rel="stylesheet" href="/${c}.css">`).join("")}
<style>body { margin: 0; }</style></head><body>
<script type="module">
import { formDialog } from "/settings-shell.js";
import { configureDialog } from "/dialog.js";
configureDialog({ report: () => '<span class="den-rb-in"><button type="button" class="den-btn">Report</button></span>' });
window.open1 = () => {
  window.h = formDialog({ title: "New persona", form: { submit: "Create", cancel: {}, rows: [
    { kind: "group", id: "g-who", label: "Who" },
    { kind: "text", id: "name", label: "Name" },
    { kind: "group", id: "g-what", label: "What it does" },
    { kind: "text", id: "instructions", label: "Instructions", multiline: true },
  ] } });
};
window.ready = true;
</script></body></html>`;

async function openPage(browser: Browser, width: number): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, reducedMotion: "reduce" });
  const p = await ctx.newPage();
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/") return r.fulfill({ contentType: "text/html", body: PAGE });
    const f = u.pathname.slice(1);
    if (/^[a-z-]+\.(js|css)$/.test(f) && fs.existsSync(path.join(SRC, f)))
      return r.fulfill({
        contentType: f.endsWith(".css") ? "text/css" : "text/javascript",
        body: fs.readFileSync(path.join(SRC, f), "utf-8"),
      });
    return r.fulfill({ status: 404, body: "" });
  });
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`${ORIGIN}/`);
  await p
    .waitForFunction(() => (window as { ready?: boolean }).ready === true, null, { timeout: 10_000 })
    .catch(() => {
      throw new Error(`the page never got ready: ${errors.join("; ") || "no error"}`);
    });
  await p.evaluate(() => (window as unknown as { open1: () => void }).open1());
  await p.locator("dialog[open] [data-dk-foot]").waitFor();
  return p;
}

for (const engine of ["chromium", "webkit"])
  describe(`den-ui form dialog (${engine})`, () => {
    const skip = () => !browsers[engine];

    for (const width of [1280, 390])
      it(`at ${width}: its groups stack, one above the other`, async () => {
        if (skip()) return;
        const p = await openPage(browsers[engine]!, width);
        const tops = await p.evaluate(() =>
          [...document.querySelectorAll('dialog[open] [data-entry="g-who"], dialog[open] [data-entry="g-what"]')].map((g) => {
            const r = g.getBoundingClientRect();
            return { top: r.top, bottom: r.bottom, left: r.left };
          }),
        );
        expect(tops).toHaveLength(2);
        expect(tops[1]!.top).toBeGreaterThanOrEqual(tops[0]!.bottom);
        expect(tops[1]!.left).toBe(tops[0]!.left);
        await p.context().close();
      });

    it("has one footer: Report on the left, then Cancel and Create, on one row", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!, 1280);
      const got = await p.evaluate(() => {
        const d = document.querySelector("dialog[open]")!;
        const foot = d.querySelector("[data-dk-foot]")!;
        const kids = [...foot.children].map((k) => ({ text: k.textContent!.trim(), top: Math.round(k.getBoundingClientRect().top) }));
        const outside = [...d.querySelectorAll("button")].filter((b) => !foot.contains(b) && /^(Report|Cancel|Create)$/.test(b.textContent!.trim())).length;
        return { outside, kids };
      });
      expect(got.outside).toBe(0);
      expect(got.kids.map((k) => k.text)).toEqual(["Report", "Cancel", "Create"]);
      expect(new Set(got.kids.map((k) => k.top)).size).toBe(1);
      await p.context().close();
    });
  });
