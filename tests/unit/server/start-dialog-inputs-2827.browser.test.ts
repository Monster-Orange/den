import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page } from "playwright";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";

let s: AgentsPageServer | null = null;
let browser: Browser | null = null;
const SHOTS = process.env.DEN_SHOTS_DIR;

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

async function open(
  width: number,
  height: number,
  mode: string,
): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width, height },
    reducedMotion: "reduce",
  });
  await signIn(ctx, s!.stateDir, s!.base);
  await ctx.addInitScript((m) => {
    localStorage.setItem("den-theme-mode", m);
  }, mode);
  const p = await ctx.newPage();
  await p.goto(`${s!.base}/agents?ws=north&start=1`);
  await p.waitForSelector("#ag-dlg[open]", { timeout: 20_000 });
  await p.waitForSelector("#ag-name", { state: "visible" });
  await p.evaluate((m) => {
    document.documentElement.dataset.mode = m;
  }, mode);
  return p;
}

const box = (p: Page, sel: string) =>
  p.$eval(sel, (e) => {
    const c = getComputedStyle(e);
    return {
      border: [c.borderTopWidth, c.borderTopStyle, c.borderLeftWidth],
      padding: [c.paddingTop, c.paddingRight, c.paddingBottom, c.paddingLeft],
      textTransform: c.textTransform,
      height: c.height,
    };
  });

const SIZES: [string, number, number][] = [
  ["phone", 390, 844],
  ["laptop", 1280, 900],
];

describe("the Start an agent pop-up's text boxes (issue 2827)", () => {
  for (const [label, w, h] of SIZES)
    for (const mode of ["light", "dark"])
      it(`Name and Folder have the select's border and padding: ${label}, ${mode}`, async () => {
        if (!browser) return;
        const p = await open(w, h, mode);
        const want = await box(p, "#ag-ws");
        expect(want.border[0]).toBe("1px");
        expect(want.border[1]).toBe("solid");
        for (const sel of ["#ag-name", "#ag-folder"]) {
          const got = await box(p, sel);
          expect([sel, got.border]).toEqual([sel, want.border]);
          expect([sel, got.padding[1]]).toEqual([sel, want.padding[1]]);
          expect([sel, got.padding[3]]).toEqual([sel, want.padding[3]]);
          expect([sel, got.textTransform]).toEqual([sel, "none"]);
        }
        const caption = await p.$eval("#ag-name-t", (e) => {
          const c = getComputedStyle(e);
          return [c.fontSize, c.lineHeight.replace(/(\.\d)\d+/, "$1")];
        });
        expect(caption).toEqual(["11px", "15.9px"]);
        if (SHOTS) {
          await p.locator("#ag-folder-h").scrollIntoViewIfNeeded();
          await p.screenshot({
            path: path.join(SHOTS, `start-dialog-${label}-${mode}.png`),
          });
        }
        await p.context().close();
      }, 60_000);

  for (const [label, w, h] of SIZES)
    for (const mode of ["light", "dark"])
      it(`Model and Version under Advanced are drawn like the other drop-downs: ${label}, ${mode}`, async () => {
        if (!browser) return;
        const p = await open(w, h, mode);
        await p.click("#ag-adv summary");
        await p.waitForSelector("#ag-model", { state: "visible" });
        const want = await box(p, "#ag-ws");
        for (const sel of ["#ag-model", "#ag-ver"]) {
          const got = await box(p, sel);
          expect([sel, got]).toEqual([sel, want]);
        }
        if (SHOTS) {
          await p.locator("#ag-model").scrollIntoViewIfNeeded();
          await p.screenshot({
            path: path.join(SHOTS, `start-advanced-${label}-${mode}.png`),
          });
        }
        await p.context().close();
      }, 60_000);

  for (const [label, w, h] of SIZES)
    for (const mode of ["light", "dark"])
      it(`the four permission choices form an even 2x2 grid with no text cut: ${label}, ${mode}`, async () => {
        if (!browser) return;
        const p = await open(w, h, mode);
        await p.click("#ag-adv summary");
        await p.waitForSelector("[data-pm]", { state: "visible" });
        const cells = await p.$$eval("[data-pm]", (els) =>
          els.map((e) => {
            const b = e.getBoundingClientRect();
            return {
              left: Math.round(b.left),
              top: Math.round(b.top),
              width: Math.round(b.width),
              height: Math.round(b.height),
              cut: e.scrollWidth > e.clientWidth + 1,
            };
          }),
        );
        expect(cells).toHaveLength(4);
        const rows = [...new Set(cells.map((c) => c.top))];
        const cols = [...new Set(cells.map((c) => c.left))];
        expect([rows.length, cols.length]).toEqual([2, 2]);
        expect(new Set(cells.map((c) => c.width)).size).toBe(1);
        expect(new Set(cells.map((c) => c.height)).size).toBe(1);
        expect(cells.some((c) => c.cut)).toBe(false);
        const lefts = await p.$$eval("[data-pm]", (els) =>
          els.map((e) => getComputedStyle(e).borderLeftWidth),
        );
        expect(lefts).toEqual(["0px", "0px", "0px", "0px"]);
        const edges = await p.$eval("[data-pm]", (first) => {
          const group = first.parentElement!;
          const inner = group.getBoundingClientRect();
          const cells = Array.from(group.querySelectorAll("[data-pm]"));
          return cells.map((cell) => {
            const b = cell.getBoundingClientRect();
            return {
              bottom: getComputedStyle(cell).borderBottomWidth,
              rightEdge: Math.round(b.right - inner.right),
            };
          });
        });
        expect(edges.slice(0, 2).map((e) => e.bottom)).toEqual(["1px", "1px"]);
        expect([edges[1].rightEdge, edges[3].rightEdge]).toEqual([0, 0]);
        if (SHOTS) {
          await p.locator('[data-pm="auto"]').scrollIntoViewIfNeeded();
          await p.screenshot({
            path: path.join(SHOTS, `start-permission-${label}-${mode}.png`),
          });
        }
        await p.context().close();
      }, 60_000);
});
