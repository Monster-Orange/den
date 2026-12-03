import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page, Route } from "playwright";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const SRC = path.join(__dirname, "../../../packages/den-ui/src");
const ORIGIN = "http://kit.test";
const TYPES: Record<string, string> = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html" };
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

async function open(b: Browser, which: string, width = 1280): Promise<Page> {
  const ctx = await b.newContext({ viewport: { width, height: 800 }, reducedMotion: "reduce" });
  const p = await ctx.newPage();
  await p.route(`${ORIGIN}/**`, (r: Route) => {
    const f = path.join(SRC, new URL(r.request().url()).pathname.replace(/^\/kit\//, ""));
    return fs.existsSync(f) ? r.fulfill({ contentType: TYPES[path.extname(f)] ?? "text/plain", body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: "" });
  });
  await p.goto(`${ORIGIN}/kit/popups.html?open=${which}`);
  await p.locator("dialog[open]").waitFor();
  return p;
}

const created = (p: Page) => p.evaluate(() => (window as unknown as { created?: Record<string, string> }).created ?? null);

for (const engine of ["chromium", "webkit"])
  describe(`the pop-up gallery's form: body and footer share one form (${engine})`, () => {
    const skip = () => !browsers[engine];

    it("Enter in a field presses the footer's primary, which sends the body's fields", async () => {
      if (skip()) return;
      const p = await open(browsers[engine]!, "form");
      await p.getByRole("textbox", { name: "Name", exact: true }).fill("Alpha");
      await p.getByRole("textbox", { name: "Short name" }).fill("al");
      await p.getByRole("textbox", { name: "Short name" }).press("Enter");
      await p.locator("dialog[open]").waitFor({ state: "detached", timeout: 3_000 }).catch(() => undefined);
      expect(await created(p)).toEqual({ name: "Alpha", short: "al" });
      expect(await p.locator("dialog[open]").count()).toBe(0);
      await p.context().close();
    });

    it("Cancel closes it without sending, even with a required field empty", async () => {
      if (skip()) return;
      const p = await open(browsers[engine]!, "form");
      await p.getByRole("button", { name: "Cancel" }).click();
      await p.locator("dialog[open]").waitFor({ state: "detached", timeout: 3_000 }).catch(() => undefined);
      expect(await p.locator("dialog[open]").count()).toBe(0);
      expect(await created(p)).toBeNull();
      await p.context().close();
    });

    for (const width of [1280, 390])
      it(`at ${width}, its footer is pinned below the body, Create last and at the end`, async () => {
        if (skip()) return;
        const p = await open(browsers[engine]!, "form", width);
        const got = await p.evaluate(() => {
          const d = document.querySelector("dialog[open]")!;
          const r = (e: Element) => e.getBoundingClientRect();
          const create = [...d.querySelectorAll("button")].find((b) => b.textContent === "Create")!;
          const short = d.querySelector('input[name="short"]')!;
          const foot = create.parentElement!;
          const pad = parseFloat(getComputedStyle(foot).paddingRight);
          return {
            below: r(create).top > r(short).bottom,
            last: foot.lastElementChild === create,
            atEnd: Math.abs(r(create).right - (r(foot).right - pad)) < 2,
            ruled: getComputedStyle(foot).borderTopStyle !== "none",
          };
        });
        expect(got).toEqual({ below: true, last: true, atEnd: true, ruled: true });
        await p.context().close();
      });

    it("its anchored filter opens under its own button, and Apply sends the ticks", async () => {
      if (skip()) return;
      const p = await b2(browsers[engine]!);
      const t = await p.locator('[data-gal="anchored"]').evaluate((e) => e.getBoundingClientRect().bottom);
      const top = await p.locator("#gal-flt").evaluate((e) => e.getBoundingClientRect().top);
      expect(top).toBeGreaterThanOrEqual(t);
      await p.getByRole("checkbox", { name: "Done" }).check();
      await p.getByRole("button", { name: "Apply" }).click();
      expect(await p.evaluate(() => (window as unknown as { filtered?: string[] }).filtered)).toEqual(["done"]);
      expect(await p.locator("#gal-flt").evaluate((e) => e.matches(":popover-open"))).toBe(false);
      await p.context().close();
    });
  });

async function b2(b: Browser): Promise<Page> {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" });
  const p = await ctx.newPage();
  await p.route(`${ORIGIN}/**`, (r: Route) => {
    const f = path.join(SRC, new URL(r.request().url()).pathname.replace(/^\/kit\//, ""));
    return fs.existsSync(f) ? r.fulfill({ contentType: TYPES[path.extname(f)] ?? "text/plain", body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: "" });
  });
  await p.goto(`${ORIGIN}/kit/popups.html?open=anchored`);
  await p.waitForFunction(() => document.querySelector("#gal-flt")?.matches(":popover-open"));
  return p;
}
