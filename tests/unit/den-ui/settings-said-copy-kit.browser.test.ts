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
${["tokens", "base", "dialog", "button", "dialog-nav", "settings-shell", "switch", "setting-row", "setting-field"].map((c) => `<link rel="stylesheet" href="/${c}.css">`).join("")}
</head><body>
<script type="module">
import { mountSettingsShell } from "/settings-shell.js";
import { settingStateText } from "/setting-row.js";
import { kitT } from "/strings.js";
window.words = { saved: settingStateText("saved", "en"), copied: kitT("en", "kit.verb.copied"), failed: kitT("en", "kit.verb.copyFailed") };
let saved = false;
const spec = () => ({
  kind: "settings", title: "Settings", base: "/", closeHref: "/", current: "keep",
  panes: [{ id: "keep", title: "Keep", rows: [
    { kind: "form", id: "nm", label: "Name", action: "", saved, rows: [{ kind: "text", id: "nm.v", label: "Name", value: "a" }], submit: "Save" },
    { kind: "text", id: "tok", label: "Token", value: "abc123", readOnly: true, copy: true },
  ] }],
});
window.shell = mountSettingsShell({
  kind: "settings",
  src: async () => spec(),
  onSubmit: async () => { saved = true; return { redraw: true }; },
});
window.shell.open("keep");
</script></body></html>`;

async function openPage(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, reducedMotion: "reduce" });
  const p = await ctx.newPage();
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const f = new URL(r.request().url()).pathname.slice(1);
    if (/^[a-z-]+\.(js|css)$/.test(f) && fs.existsSync(path.join(SRC, f)))
      return r.fulfill({ contentType: f.endsWith(".css") ? "text/css" : "text/javascript", body: fs.readFileSync(path.join(SRC, f), "utf-8") });
    return r.fulfill({ contentType: "text/html", body: PAGE });
  });
  await p.goto(`${ORIGIN}/home`);
  await p.getByRole("button", { name: "Save" }).waitFor({ timeout: 10_000 });
  return p;
}

const frames = (p: Page) => p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))));
const words = (p: Page) => p.evaluate(() => (window as unknown as { words: Record<string, string> }).words);

for (const engine of ["chromium", "webkit"])
  describe(`den-ui settings: what a row says after it acts (${engine})`, () => {
    const skip = () => !browsers[engine];

    it("a save whose redraw already says saved still shows the word once", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!);
      const w = await words(p);
      await p.getByRole("button", { name: "Save" }).click();
      const line = p.locator('[data-entry="nm"] [role="status"]');
      await p.waitForFunction(() => !document.querySelector('[data-entry="nm"] [data-dn-said]'), null, { timeout: 5_000 });
      await frames(p);
      expect((await line.textContent())?.trim()).toBe(w.saved);
      await p.context().close();
    });

    it("Copy falls back when the clipboard refuses, and says so when both fail", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!);
      const w = await words(p);
      await p.evaluate(() => {
        const nav = navigator as unknown as { clipboard: unknown };
        Object.defineProperty(nav, "clipboard", { configurable: true, value: { writeText: () => Promise.reject(new Error("denied")) } });
        (window as unknown as { execOk: boolean }).execOk = true;
        document.execCommand = () => (window as unknown as { execOk: boolean }).execOk;
      });
      await p.locator("button[data-den-copy]").click();
      await p.waitForFunction((t) => document.querySelector("button[data-den-copy]")?.textContent === t, w.copied, { timeout: 3_000 });
      await p.evaluate(() => ((window as unknown as { execOk: boolean }).execOk = false));
      await p.locator("button[data-den-copy]").click();
      await p.waitForFunction((t) => document.querySelector("button[data-den-copy]")?.textContent === t, w.failed, { timeout: 3_000 });
      expect(await p.locator("button[data-den-copy]").textContent()).toBe(w.failed);
      await p.context().close();
    });
  });
