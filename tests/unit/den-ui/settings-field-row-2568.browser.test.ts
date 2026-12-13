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

const CSS = ["tokens", "base", "button", "dialog-nav", "settings-shell"];
const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${CSS.map((c) => `<link rel="stylesheet" href="/${c}.css">`).join("")}
<style>body { margin: 0; padding: 16px; }</style></head><body>
<script type="module">
import { settingsPaneHtml, saveErrorHtml } from "/settings-shell.js";
const form = (id, type) => ({ kind: "form", id, action: "", submit: "Save",
  rows: [{ kind: "text", id: id + ".v", name: "v", type, label: "Token" }] });
document.body.innerHTML =
  settingsPaneHtml({ panes: [{ id: "a", rows: [form("secret", "password"), form("plain", "text")] }] }, "a") +
  saveErrorHtml("en", "The file could not be written on this machine. Check that the disk is not full, then save again.");
window.ready = true;
</script></body></html>`;

async function openPage(browser: Browser, width: number): Promise<Page> {
  const ctx = await browser.newContext({
    viewport: { width, height: 844 },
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
  await p.waitForFunction(
    () => (window as { ready?: boolean }).ready === true,
    null,
    { timeout: 10_000 },
  );
  return p;
}

const box = async (p: Page, sel: string) =>
  (await p.locator(sel).boundingBox())!;

for (const engine of ["chromium", "webkit"])
  describe(`issue 2568: den-ui settings fields (${engine})`, () => {
    const skip = () => !browsers[engine];

    it("a password box is styled as a text box is", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!, 1280);
      const look = (type: string) =>
        p.locator(`input[type="${type}"]`).evaluate((e) => {
          const c = getComputedStyle(e);
          return [c.minHeight, c.borderRadius, c.borderTopColor, c.padding];
        });
      expect(await look("password")).toEqual(await look("text"));
      await p.context().close();
    });

    it("the box and the button beside it share a line and a height", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!, 1280);
      for (const id of ["secret", "plain"]) {
        const input = await box(p, `[data-entry="${id}"] input`);
        const save = await box(p, `[data-entry="${id}"] button[type="submit"]`);
        expect(Math.abs(input.height - save.height)).toBeLessThanOrEqual(1);
        expect(Math.abs(input.y - save.y)).toBeLessThanOrEqual(1);
      }
      await p.context().close();
    });

    it("the arrived-at row is shaded past its text on both sides", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!, 1280);
      const spread = await p.locator('[data-entry="secret"]').evaluate((e) => {
        e.classList.add("dn-flash");
        const c = getComputedStyle(e);
        const px = c.boxShadow.match(/-?[0-9.]+px/g) ?? [];
        return Number.parseFloat(px[3] ?? "0") + Number.parseFloat(c.paddingLeft);
      });
      expect(spread).toBeGreaterThanOrEqual(8);
      const next = await p.locator('[data-entry="plain"]').evaluate((e) => {
        e.classList.add("dn-flash");
        const before = e.getBoundingClientRect().y;
        const colour = getComputedStyle(e).borderTopColor;
        e.classList.remove("dn-flash");
        return { colour, moved: e.getBoundingClientRect().y - before };
      });
      expect(next).toEqual({ colour: "rgba(0, 0, 0, 0)", moved: 0 });
      const after = await p
        .locator('[data-entry="plain"]')
        .evaluate((e) => getComputedStyle(e).borderTopColor);
      expect(after).toBe("rgba(0, 0, 0, 0)");
      await p.context().close();
    });

    it("at 390 a long save error sits beside its icon", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!, 390);
      const icon = await box(p, "[data-dn-save] svg");
      const text = await box(p, "[data-dn-save] span");
      expect(icon.x + icon.width).toBeLessThanOrEqual(text.x);
      expect(icon.y).toBeLessThan(text.y + text.height);
      expect(text.y).toBeLessThan(icon.y + icon.height);
      await p.context().close();
    });
  });
