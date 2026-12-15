import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const SRC = path.join(__dirname, "../../../packages/den-ui/src");
const ORIGIN = "http://kit.test";
let browser: Browser | null = null;

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser] });
});

const row = (id: string) =>
  `<div data-item="${id}" data-tone="warm"><span data-handle="${id}">::</span> <button type="button" data-open="${id}">${id}</button></div>`;

const PAGE = `<!doctype html><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/tokens.css"><link rel="stylesheet" href="/sortable.css">
<style>[data-item]{height:44px;display:flex;align-items:center;gap:8px}
#box{height:300px;overflow:auto;width:300px}</style>
<div id="box">
<div data-list="top">${row("a")}${row("b")}</div>
<div data-list="rest">${["c", "d", "e", "f", "g", "h", "i", "j"].map(row).join("")}</div>
<div data-list="shut">${row("z")}</div>
</div>
<script type="module">
import { sortable } from "/sortable.js";
window.log = { drops: [], clicks: [], seen: [] };
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-open]");
  if (b) window.log.clicks.push(b.dataset.open);
});
sortable(document.getElementById("box"), {
  item: "[data-item]",
  handle: "[data-handle]",
  list: "[data-list]",
  strip: ["data-item"],
  gapLabel: (item, list) => {
    const rows = [...list.querySelectorAll("[data-item]")];
    return (rows.indexOf(item) + 1) + "/" + rows.length;
  },
  allow: (item, list) => list.dataset.list !== "shut",
  onStart: () => window.log.seen.push("start"),
  onEnd: () => window.log.seen.push("end"),
  onDrop: ({ item, list, from, prev, next }) =>
    window.log.seen.push("drop") &&
    window.log.drops.push({
      item: item.dataset.item,
      list: list.dataset.list,
      from: from.dataset.list,
      prev: prev?.dataset.item ?? null,
      next: next?.dataset.item ?? null,
    }),
});
window.ready = true;
</script>`;

async function page(): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 400, height: 500 },
    hasTouch: true,
    reducedMotion: "reduce",
  });
  await ctx.route(`${ORIGIN}/**`, async (route) => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (!name) return route.fulfill({ contentType: "text/html", body: PAGE });
    const file = path.join(SRC, path.basename(name));
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: "" });
    return route.fulfill({
      contentType: file.endsWith(".css") ? "text/css" : "text/javascript",
      body: fs.readFileSync(file, "utf8"),
    });
  });
  const p = await ctx.newPage();
  await p.goto(`${ORIGIN}/`);
  await p.waitForFunction(() => (window as any).ready, null, {
    timeout: 10_000,
  });
  return p;
}

const order = (p: Page, list: string) =>
  p
    .locator(`[data-list="${list}"] [data-item]`)
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.item));
const drops = (p: Page) => p.evaluate(() => (window as any).log.drops);
const clicks = (p: Page) => p.evaluate(() => (window as any).log.clicks);
const ghost = (p: Page) => p.locator("[data-sort-ghost]");
const mid = async (p: Page, sel: string, dy = 0) => {
  const b = (await p.locator(sel).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 + dy };
};
const grab = async (p: Page, id: string) => {
  const g = await mid(p, `[data-handle="${id}"]`);
  await p.mouse.move(g.x, g.y);
  await p.mouse.down();
  await p.mouse.move(g.x, g.y + 8, { steps: 2 });
};
const over = async (p: Page, id: string, dy: number) => {
  const t = await mid(p, `[data-item="${id}"]`, dy);
  await p.mouse.move(t.x, t.y, { steps: 6 });
};

describe("den-ui sortable (issue 2546)", () => {
  it("a ghost follows the pointer and the row moves live to open the gap; release reports where it landed", async () => {
    if (!browser) return;
    const p = await page();
    await grab(p, "c");
    expect(await ghost(p).count()).toBe(1);
    const before = (await ghost(p).boundingBox())!;
    await over(p, "e", 10);
    expect((await ghost(p).boundingBox())!.y).toBeGreaterThan(before.y + 40);
    expect((await order(p, "rest")).slice(0, 3)).toEqual(["d", "e", "c"]);
    expect(
      await p.locator('[data-item="c"]').getAttribute("data-sort-gap"),
    ).toBe("");
    expect(await ghost(p).getAttribute("data-tone")).toBe("warm");
    expect(await ghost(p).getAttribute("data-item")).toBeNull();
    expect(
      await p.locator('[data-item="c"]').getAttribute("data-sort-label"),
    ).toBe("3/8");
    await p.mouse.up();
    expect(await p.locator("[data-sort-label]").count()).toBe(0);
    expect(await ghost(p).count()).toBe(0);
    expect(await p.locator("[data-sort-gap]").count()).toBe(0);
    expect(await drops(p)).toEqual([
      { item: "c", list: "rest", from: "rest", prev: "e", next: "f" },
    ]);
    expect(await clicks(p)).toEqual([]);
    expect(await p.evaluate(() => (window as any).log.seen)).toEqual([
      "start",
      "drop",
      "end",
    ]);
    await p.context().close();
  }, 60_000);

  it("a row crosses into another list; one that refuses it never takes it", async () => {
    if (!browser) return;
    const p = await page();
    await grab(p, "c");
    await over(p, "a", -10);
    expect(await order(p, "top")).toEqual(["c", "a", "b"]);
    await p.mouse.up();
    expect(await drops(p)).toEqual([
      { item: "c", list: "top", from: "rest", prev: null, next: "a" },
    ]);
    await p.locator("#box").evaluate((b) => (b.scrollTop = b.scrollHeight));
    await grab(p, "i");
    await over(p, "z", 0);
    expect(await order(p, "shut")).toEqual(["z"]);
    await p.mouse.up();
    await p.context().close();
  }, 60_000);

  it("Esc puts the row back and reports nothing", async () => {
    if (!browser) return;
    const p = await page();
    const was = await order(p, "rest");
    await grab(p, "c");
    await over(p, "e", 10);
    await p.keyboard.press("Escape");
    expect(await ghost(p).count()).toBe(0);
    expect(await order(p, "rest")).toEqual(was);
    await p.mouse.up();
    expect(await drops(p)).toEqual([]);
    expect(await clicks(p)).toEqual([]);
    await p.context().close();
  }, 60_000);

  it("the list scrolls while the pointer is near its edge", async () => {
    if (!browser) return;
    const p = await page();
    const box = (await p.locator("#box").boundingBox())!;
    await grab(p, "a");
    await p.mouse.move(box.x + 100, box.y + box.height - 8, { steps: 6 });
    await p.waitForFunction(
      () => document.getElementById("box")!.scrollTop > 60,
      null,
      { timeout: 5_000 },
    );
    expect(await ghost(p).count()).toBe(1);
    await p.keyboard.press("Escape");
    await p.context().close();
  }, 60_000);

  it("a plain click on a row or its handle still works", async () => {
    if (!browser) return;
    const p = await page();
    await p.locator('[data-open="b"]').click();
    expect(await clicks(p)).toEqual(["b"]);
    expect(await drops(p)).toEqual([]);
    await p.context().close();
  }, 60_000);

  const touchOn = async (p: Page) => {
    const cdp = await p.context().newCDPSession(p);
    return (type: string, at?: { x: number; y: number }) =>
      cdp.send("Input.dispatchTouchEvent", {
        type: type as "touchStart",
        touchPoints: at ? [at] : [],
      });
  };

  it("on touch, a quick swipe does not lift the row", async () => {
    if (!browser) return;
    const p = await page();
    const touch = await touchOn(p);
    const from = await mid(p, '[data-open="c"]');
    await touch("touchStart", from);
    await touch("touchMove", { x: from.x, y: from.y + 40 });
    expect(await ghost(p).count()).toBe(0);
    await touch("touchEnd");
    expect(await drops(p)).toEqual([]);
    await p.context().close();
  }, 60_000);

  it("on touch, a long press lifts the row", async () => {
    if (!browser) return;
    const p = await page();
    const touch = await touchOn(p);
    const at = await mid(p, '[data-open="c"]');
    await touch("touchStart", at);
    await ghost(p).waitFor({ timeout: 5_000 });
    const to = await mid(p, '[data-item="d"]', 10);
    await touch("touchMove", to);
    await touch("touchEnd");
    expect(await drops(p)).toEqual([
      { item: "c", list: "rest", from: "rest", prev: "d", next: "e" },
    ]);
    expect((await order(p, "rest")).slice(0, 2)).toEqual(["d", "c"]);
    await p.context().close();
  }, 60_000);
});
