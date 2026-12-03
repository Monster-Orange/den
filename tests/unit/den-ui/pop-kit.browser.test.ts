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

const SPEC = {
  id: "flt",
  anchored: true,
  title: "Filter",
  body: '<form id="flt-f"><label><input type="checkbox" name="tag" value="a" data-pop-focus> Alpha</label><label><input type="checkbox" name="tag" value="b"> Beta</label></form>',
  actions: [
    { label: "Apply", value: "apply", kind: "primary", attrs: { form: "flt-f" } },
    { label: "Cancel", value: "cancel" },
  ],
};

const page = (script: boolean) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${["tokens", "base", "button", "dialog"].map((c) => `<link rel="stylesheet" href="/${c}.css">`).join("")}
<style>body { margin: 0; height: 3000px; } .t { position: absolute; right: 40px; }</style></head><body>
<button type="button" class="t" id="top" style="top: 100px" popovertarget="flt">Filter</button>
<button type="button" class="t" id="low" style="top: 700px" popovertarget="flt">Filter low</button>
<button type="button" id="else" style="position: absolute; left: 20px; top: 400px">Elsewhere</button>
<script type="module">
import { dialogHtml, mountPop } from "/dialog.js";
document.body.insertAdjacentHTML("beforeend", dialogHtml(${JSON.stringify(SPEC)}));
${
  script
    ? `window.log = [];
window.pop = mountPop(document.getElementById("flt"), {
  onToggle: (open) => window.log.push(open ? "open" : "shut"),
  onAction: (value, d) => { window.log.push(value + ":" + new FormData(document.getElementById("flt-f")).getAll("tag").join(",")); return false; },
});
document.getElementById("flt-f").addEventListener("submit", (e) => e.preventDefault());`
    : ""
}
window.ready = true;
</script></body></html>`;

async function openPage(b: Browser, width: number, script = true): Promise<Page> {
  const ctx = await b.newContext({ viewport: { width, height: 800 }, reducedMotion: "reduce" });
  const p = await ctx.newPage();
  await p.route(`${ORIGIN}/**`, (r: Route) => {
    const f = new URL(r.request().url()).pathname.slice(1);
    if (/^[a-z-]+\.(js|css)$/.test(f) && fs.existsSync(path.join(SRC, f)))
      return r.fulfill({ contentType: f.endsWith(".css") ? "text/css" : "text/javascript", body: fs.readFileSync(path.join(SRC, f), "utf-8") });
    if (f === "") return r.fulfill({ contentType: "text/html", body: page(script) });
    return r.fulfill({ status: 404, body: "" });
  });
  await p.goto(`${ORIGIN}/`);
  await p.waitForFunction(() => (window as { ready?: boolean }).ready === true);
  return p;
}

const pop = (p: Page) => p.locator("#flt");
const isOpen = (p: Page) => pop(p).evaluate((d) => d.matches(":popover-open"));
const box = (p: Page, sel: string) => p.locator(sel).evaluate((e) => JSON.parse(JSON.stringify(e.getBoundingClientRect())) as DOMRect);
const log = (p: Page) => p.evaluate(() => (window as unknown as { log: string[] }).log);
const settled = (p: Page) => p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

for (const engine of ["chromium", "webkit"])
  describe(`den-ui anchored pop-up (${engine})`, () => {
    const skip = () => !browsers[engine];

    it("opens below its trigger, right-aligned to it, with no more height than the room left", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!, 1280);
      await p.locator("#top").click();
      await settled(p);
      const t = await box(p, "#top");
      const d = await box(p, "#flt");
      expect(d.top).toBeGreaterThanOrEqual(t.bottom);
      expect(d.top - t.bottom).toBeLessThan(12);
      expect(Math.abs(d.right - t.right)).toBeLessThanOrEqual(1);
      expect(d.bottom).toBeLessThanOrEqual(800 - 16 + 1);
      await p.context().close();
    });

    it("flips above a trigger near the bottom, where there is more room", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!, 1280);
      await p.locator("#low").click();
      await settled(p);
      const t = await box(p, "#low");
      const d = await box(p, "#flt");
      expect(d.bottom).toBeLessThanOrEqual(t.top);
      expect(t.top - d.bottom).toBeLessThan(12);
      expect(d.top).toBeGreaterThanOrEqual(16 - 1);
      await p.context().close();
    });

    it("is not modal: focus goes to [data-pop-focus], aria-expanded follows, Esc closes it and focus goes back", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!, 1280);
      await p.locator("#top").click();
      await settled(p);
      expect(await pop(p).evaluate((d) => d.matches(":modal"))).toBe(false);
      expect(await p.evaluate(() => (document.activeElement as HTMLInputElement | null)?.value)).toBe("a");
      expect(await p.locator("#top").getAttribute("aria-expanded")).toBe("true");
      await p.keyboard.press("Escape");
      expect(await isOpen(p)).toBe(false);
      expect(await p.evaluate(() => document.activeElement?.id)).toBe("top");
      await p.waitForFunction(() => document.getElementById("top")?.getAttribute("aria-expanded") === "false", null, { timeout: 2_000 }).catch(() => undefined);
      expect(await p.locator("#top").getAttribute("aria-expanded")).toBe("false");
      expect(await log(p)).toEqual(["open", "shut"]);
      await p.context().close();
    });

    it("a click outside, the ✕ and Cancel each close it", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!, 1280);
      for (const shut of [() => p.mouse.click(30, 600), () => p.getByRole("button", { name: "Close" }).click(), () => p.getByRole("button", { name: "Cancel" }).click()]) {
        await p.locator("#top").click();
        expect(await isOpen(p)).toBe(true);
        await shut();
        expect(await isOpen(p)).toBe(false);
      }
      await p.context().close();
    });

    it("its footer's Apply submits the body's form by form=, and its Report sits at the footer's start", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!, 1280);
      await p.locator("#top").click();
      await p.getByRole("checkbox", { name: "Beta" }).check();
      await p.getByRole("button", { name: "Apply" }).click();
      expect(await log(p)).toContain("apply:b");
      expect(await pop(p).locator("[data-dk-start] [data-dk-report-open]").count()).toBe(1);
      const order = await pop(p).getByRole("button").allTextContents();
      expect(order.slice(-2)).toEqual(["Cancel", "Apply"]);
      await p.context().close();
    });

    it("closes when its trigger scrolls out of view", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!, 1280);
      await p.locator("#top").click();
      await p.evaluate(() => window.scrollTo(0, 400));
      await settled(p);
      expect(await isOpen(p)).toBe(false);
      await p.context().close();
    });

    it("at 390 it is a bottom sheet: full width, at most 85% high, over a backdrop", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!, 390);
      await p.locator("#top").click();
      await settled(p);
      const d = await box(p, "#flt");
      expect(Math.round(d.left)).toBe(0);
      expect(Math.round(d.width)).toBe(390);
      expect(Math.round(d.bottom)).toBe(800);
      expect(d.height).toBeLessThanOrEqual(800 * 0.85 + 1);
      const scrim = await pop(p).evaluate((e) => getComputedStyle(e, "::backdrop").backgroundColor);
      expect(scrim).not.toMatch(/^(transparent|rgba\(0, 0, 0, 0\))$/);
      await p.context().close();
    });

    it("with no script, the native popover still opens it centred, and the ✕ closes it", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!, 1280, false);
      await p.locator("#top").click();
      expect(await isOpen(p)).toBe(true);
      const d = await box(p, "#flt");
      expect(Math.abs(d.left - (1280 - d.right))).toBeLessThanOrEqual(2);
      await p.getByRole("button", { name: "Close" }).click();
      expect(await isOpen(p)).toBe(false);
      await p.context().close();
    });
  });
