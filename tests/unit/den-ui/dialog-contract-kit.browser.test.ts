import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page, Route } from "playwright";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { dialogContract, expectDialogContract } from "../../../packages/den-ui/src/dialog-contract.js";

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

async function newPage(b: Browser): Promise<Page> {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" });
  const p = await ctx.newPage();
  await p.route(`${ORIGIN}/**`, (r: Route) => {
    const f = path.join(SRC, new URL(r.request().url()).pathname.replace(/^\/kit\//, ""));
    return fs.existsSync(f) ? r.fulfill({ contentType: TYPES[path.extname(f)] ?? "text/plain", body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: "" });
  });
  return p;
}

const gallery = (which: string, then?: (p: Page) => Promise<void>) => async (p: Page) => {
  await p.goto(`${ORIGIN}/kit/popups.html?open=${which}`);
  await p.waitForFunction(() => !!document.querySelector(":is(dialog[open], dialog:popover-open) [data-dk-start]"));
  await then?.(p);
};

const BREAK: Record<string, (p: Page) => Promise<void>> = {
  "no Report": (p) => p.evaluate(() => document.querySelector("dialog[open] [data-dk-start]")!.replaceChildren()),
  "primary first": (p) =>
    p.evaluate(() => {
      const start = document.querySelector("dialog[open] [data-dk-start]")!;
      start.after(start.parentElement!.querySelector('[data-dk="ok"]')!);
    }),
  "small ✕": (p) => p.evaluate(() => document.querySelector<HTMLElement>('dialog[open] [data-dk="close"]')!.setAttribute("style", "inline-size: 20px; block-size: 20px")),
  "the whole pop-up scrolls": (p) =>
    p.evaluate(() => {
      const d = document.querySelector<HTMLElement>("dialog[open]")!;
      d.style.overflow = "auto";
      const b = d.querySelector<HTMLElement>('[id$="-body"]')!;
      b.style.overflow = "visible";
      b.style.flex = "none";
      b.insertAdjacentHTML("beforeend", "<div style='height: 2000px'></div>");
    }),
  "overlapping footer buttons": (p) =>
    p.evaluate(() => document.querySelector<HTMLElement>('dialog[open] [data-dk="ok"]')!.setAttribute("style", "margin-inline-start: -60px")),
  "a footer short of the edge": (p) =>
    p.evaluate(() => document.querySelector<HTMLElement>("dialog[open] [data-dk-start]")!.parentElement!.setAttribute("style", "margin-inline-end: 30px")),
};
const WANT: Record<string, RegExp> = {
  "no Report": /no Report at its start/,
  "primary first": /primary is not the footer's last action/,
  "small ✕": /the ✕ is 20x20px, under (36|44)/,
  "the whole pop-up scrolls": /(itself scrolls|body does not scroll)/,
  "overlapping footer buttons": /overlap$/,
  "a footer short of the edge": /footer spans .* not the pop-up's/,
};

for (const engine of ["chromium", "webkit"])
  describe(`den-ui expectDialogContract (${engine})`, () => {
    const skip = () => !browsers[engine];

    for (const which of ["confirm", "form", "long", "details", "busy", "settings", "anchored"])
      it(`the gallery's "${which}" pop-up keeps the frame at 1280x800 and 390x844`, async () => {
        if (skip()) return;
        const p = await newPage(browsers[engine]!);
        await expect(expectDialogContract(p, { open: gallery(which) })).resolves.toEqual({ problems: [] });
        await p.context().close();
      }, 60_000);

    for (const [what, wreck] of Object.entries(BREAK))
      it(`fails a pop-up with ${what}`, async () => {
        if (skip()) return;
        const p = await newPage(browsers[engine]!);
        const r = await dialogContract(p, { open: gallery("confirm", wreck) });
        expect(r.problems.filter((x) => WANT[what]!.test(x)).length).toBeGreaterThanOrEqual(1);
        await p.context().close();
      }, 60_000);

    it("fails a footer action under 44px on a phone", async () => {
      if (skip()) return;
      const p = await newPage(browsers[engine]!);
      const r = await dialogContract(p, {
        sizes: [[390, 844]],
        open: gallery("confirm", (pg) => pg.evaluate(() => document.querySelector<HTMLElement>('dialog[open] [data-dk="ok"]')!.setAttribute("style", "min-height: 0; height: 30px"))),
      });
      expect(r.problems.filter((x) => /"Delete" is 30px tall, under 44/.test(x))).toHaveLength(1);
      await p.context().close();
    }, 60_000);
  });
