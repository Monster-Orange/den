import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "../server/helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "../server/helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const BROWSERS = ["chromium", "webkit"] as const;
const SCHEMES = ["light", "dark"] as const;
type BrowserName = (typeof BROWSERS)[number];

let s: AgentsPageServer | null = null;
const browsers: Partial<Record<BrowserName, Browser>> = {};

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    for (const b of BROWSERS) browsers[b] = await launchBrowser(pw[b]);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
}, 120_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: Object.values(browsers), servers: [s] });
}, 90_000);

async function open(
  b: Browser,
  scheme: (typeof SCHEMES)[number],
  width: number,
): Promise<Page> {
  const ctx = await b.newContext({
    viewport: { width, height: 844 },
    colorScheme: scheme,
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  await signInPage(p, s!.stateDir, s!.base, "/");
  await p.waitForFunction(() => "denShell" in window, undefined, {
    timeout: 20_000,
    polling: 100,
  });
  await p
    .waitForFunction(
      () => document.getElementById("den-bell")?.dataset.wired === "1",
      undefined,
      { timeout: 15_000 },
    )
    .catch(() => {});
  for (let i = 0; i < 3; i++) {
    const shown = await p
      .getByRole("dialog")
      .waitFor({ state: "visible", timeout: 1500 })
      .then(
        () => true,
        () => false,
      );
    if (!shown) break;
    await p.keyboard.press("Escape");
    await p.getByRole("dialog").waitFor({ state: "hidden", timeout: 5000 });
  }
  return p;
}

type Box = { l: number; r: number; t: number; b: number; w: number; h: number };
type Probe = {
  search: Box & {
    svgW: number;
    svgs: number;
    named: boolean;
    popup: string;
    kit: string;
  };
  report: (Box & { svgs: number; named: boolean; labelW: number[] }) | null;
  theme: Box & { svgs: number; named: boolean; glyphs: boolean; popup: string };
  controls: { id: string; box: Box }[];
  viewport: number;
  scrollW: number;
  logoShadows: string[];
};

const probe = (p: Page): Promise<Probe> =>
  p.evaluate(() => {
    const box = (e: Element): Box => {
      const r = e.getBoundingClientRect();
      return {
        l: r.left,
        r: r.right,
        t: r.top,
        b: r.bottom,
        w: r.width,
        h: r.height,
      };
    };
    const named = (e: Element) =>
      !!(e.getAttribute("aria-label")?.trim() || e.textContent?.trim());
    const top = document.querySelector("header")!;
    const search = top.querySelector<HTMLElement>("#den-search")!;
    const report = top.querySelector<HTMLElement>("[data-den-report]");
    const theme = top.querySelector<HTMLElement>("#appearance-btn")!;
    const svgIn = (e: Element) => [...e.querySelectorAll("svg")];
    const controls = [
      ...top.querySelectorAll<HTMLElement>("button, a[href], input, select"),
    ]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      })
      .map((e, i) => ({
        id: e.id || e.getAttribute("aria-label") || String(i),
        box: box(e),
      }));
    const logoEls = [...top.querySelectorAll("#den-mark, #den-mark *")];
    return {
      search: {
        ...box(search),
        svgW: svgIn(search).reduce(
          (w, e) => w + e.getBoundingClientRect().width,
          0,
        ),
        svgs: svgIn(search).length,
        named: named(search),
        popup: search.getAttribute("aria-haspopup") ?? "",
        kit: search.getAttribute("data-nav-kit") ?? "",
      },
      report: report
        ? {
            ...box(report),
            svgs: svgIn(report).length,
            named: named(report),
            labelW: [...report.querySelectorAll(":scope > span")]
              .filter((e) => e.textContent?.trim())
              .map((e) => e.getBoundingClientRect().width),
          }
        : null,
      theme: {
        ...box(theme),
        svgs: svgIn(theme).length,
        named: named(theme),
        glyphs: /[◐▾]/.test(theme.textContent ?? ""),
        popup: theme.getAttribute("aria-haspopup") ?? "",
      },
      controls,
      viewport: document.documentElement.clientWidth,
      scrollW: document.documentElement.scrollWidth,
      logoShadows: logoEls
        .map((e) => getComputedStyle(e).boxShadow)
        .filter((v) => v && v !== "none"),
    };
  });

const overlap = (a: Box, c: Box) =>
  a.l < c.r - 0.5 && c.l < a.r - 0.5 && a.t < c.b - 0.5 && c.t < a.b - 0.5;

describe("the kit's top bar at phone width draws search, Report and the theme switch as icons (issue 3091)", () => {
  for (const name of BROWSERS)
    for (const scheme of SCHEMES)
      it(`${name} ${scheme} 390 px`, async () => {
        const p = await open(browsers[name]!, scheme, 390);
        const d = await probe(p);
        expect(d.search.w).toBeLessThanOrEqual(44);
        expect(Math.abs(d.search.w - d.search.h)).toBeLessThanOrEqual(1);
        expect(d.search.svgs).toBe(1);
        expect(d.search.svgW).toBeGreaterThanOrEqual(14);
        expect(d.search.named).toBe(true);
        expect(d.search.popup).toBe("dialog");
        expect(d.search.kit).toBe("search");
        expect(d.report).not.toBeNull();
        expect(d.report!.w).toBeLessThanOrEqual(44);
        expect(d.report!.svgs).toBe(1);
        expect(d.report!.named).toBe(true);
        expect(d.report!.labelW).toHaveLength(1);
        expect(d.report!.labelW[0]).toBeLessThanOrEqual(1);
        expect(d.theme.svgs).toBe(1);
        expect(d.theme.glyphs).toBe(false);
        expect(d.theme.named).toBe(true);
        expect(d.theme.popup).toBe("menu");
        expect(d.viewport - d.theme.r).toBeGreaterThanOrEqual(4);
        for (const c of d.controls)
          expect(c.box.r).toBeLessThanOrEqual(d.viewport);
        for (let i = 0; i < d.controls.length; i++)
          for (let j = i + 1; j < d.controls.length; j++)
            if (overlap(d.controls[i]!.box, d.controls[j]!.box))
              throw new Error(
                `controls overlap: ${d.controls[i]!.id} and ${d.controls[j]!.id}`,
              );
        expect(d.scrollW).toBeLessThanOrEqual(d.viewport);
        expect(d.logoShadows).toEqual([]);
        await p.click("#den-search");
        const dlg = p.getByRole("dialog");
        await dlg.waitFor({ timeout: 10_000 });
        expect((await dlg.boundingBox())!.width).toBeGreaterThanOrEqual(350);
        expect(await p.getByRole("combobox").count()).toBeGreaterThan(0);
        await p.keyboard.press("Escape");
        await dlg.waitFor({ state: "hidden", timeout: 10_000 });
        await p.context().close();
      }, 90_000);

  for (const name of BROWSERS)
    for (const scheme of SCHEMES)
      it(`${name} ${scheme} 1280 px: the theme switch is one drawn icon and the logo has no ring`, async () => {
        const p = await open(browsers[name]!, scheme, 1280);
        const d = await probe(p);
        expect(d.theme.svgs).toBe(1);
        expect(d.theme.glyphs).toBe(false);
        expect(d.logoShadows).toEqual([]);
        await p.context().close();
      }, 90_000);
});
