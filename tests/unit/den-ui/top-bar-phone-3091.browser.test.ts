import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "../server/helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "../server/helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { seeWhatsNew } from "../server/helpers/whats-new-seen.js";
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
  await seeWhatsNew(ctx, s!.base);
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
    const theme = document.querySelector<HTMLElement>("#appearance-btn")!;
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

const NAMES = ["Northwind Trading Company", "storefront-redesign-and-search"];

async function named(p: Page): Promise<void> {
  await p.locator("#ws-pill").waitFor({ timeout: 15_000 });
  await p.waitForFunction(() =>
    document.getElementById("org-crumb")!.textContent!.includes("acme"),
  );
  await p.evaluate(([company, project]) => {
    (
      window as unknown as { denShell: { setOrg(o: unknown): void } }
    ).denShell.setOrg({ id: "acme", title: company });
    const rename = (id: string, to: string) => {
      const walk = document.createTreeWalker(
        document.getElementById(id)!,
        NodeFilter.SHOW_TEXT,
      );
      const words: Node[] = [];
      while (walk.nextNode()) {
        const text = walk.currentNode.textContent!.trim();
        if (text && text !== "▾") words.push(walk.currentNode);
      }
      words.pop()!.textContent = to;
    };
    rename("ws-pill", project!);
    document.querySelector<HTMLElement>("#org-crumb")!.hidden = false;
    const n = document.querySelector<HTMLElement>("#den-bell .den-bell-n")!;
    n.hidden = false;
    n.textContent = "99+";
  }, NAMES);
  await p.waitForFunction(
    (project) =>
      document
        .getElementById("ws-pill")!
        .getAttribute("aria-label")
        ?.includes(project!),
    NAMES[1],
  );
}

const row = (p: Page) =>
  p.evaluate(() => {
    const q = (sel: string) => document.querySelector<HTMLElement>(sel);
    const rect = (sel: string) => q(sel)?.getBoundingClientRect();
    const parts = [
      "#den-menu-btn",
      "header .den-brand",
      "header .den-scope",
      "#den-search",
      "#den-chip-fold",
      "header [data-den-report]",
      "#den-bell",
    ]
      .map((sel) => ({ sel, r: rect(sel) }))
      .filter((a) => a.r && a.r.width > 0)
      .map((a) => ({
        sel: a.sel,
        l: a.r!.left,
        r: a.r!.right,
        w: a.r!.width,
        h: a.r!.height,
        mid: a.r!.top + a.r!.height / 2,
      }));
    const text = (sel: string) => {
      const el = q(sel)!;
      const css = getComputedStyle(el);
      return [css.fontSize, css.fontWeight, el.getBoundingClientRect().height];
    };
    const clipped: string[] = [];
    for (const sel of ["header .den-org-name", "#ws-pill .den-vn"]) {
      const el = q(sel)!;
      const was = el.textContent;
      el.textContent = "gpy 開発 Ẅ gpy";
      const range = document.createRange();
      range.selectNodeContents(el);
      const t = range.getBoundingClientRect();
      for (let b: HTMLElement | null = el; b; b = b.parentElement) {
        if (b.matches("header")) break;
        if (getComputedStyle(b).overflowY === "visible") continue;
        const r = b.getBoundingClientRect();
        if (t.top < r.top - 0.25 || t.bottom > r.bottom + 0.25)
          clipped.push(`${sel} in ${b.id || b.className}`);
      }
      el.textContent = was;
    }
    const w = document.documentElement.clientWidth;
    return {
      header: rect("header.den-top")!.height,
      parts,
      company: text("header .den-org-name"),
      project: text("#ws-pill .den-vn"),
      clipped,
      countGap: w - (rect("#den-bell .den-bell-n")?.right ?? w),
      countSeen: (rect("#den-bell .den-bell-n")?.width ?? 0) > 0,
      count: rect("#den-bell .den-bell-n")!.toJSON() as DOMRect,
      bell: rect("#den-bell")!.toJSON() as DOMRect,
      spoken: q("#ws-pill")!.getAttribute("aria-label") ?? "",
      sideways: document.documentElement.scrollWidth - w,
      envW: rect("#env-btn")?.width ?? 0,
    };
  });

describe("the phone bar is one row (issue 3091, approved mock version 7)", () => {
  for (const name of BROWSERS)
    for (const width of [390, 360])
      it(`${name} ${width} px: one 48 px row with 44 px tap areas and both names`, async () => {
        const p = await open(browsers[name]!, "light", width);
        await named(p);
        const d = await row(p);
        expect(d.header).toBeLessThanOrEqual(49);
        expect(d.parts.map((a) => a.sel)).toEqual(
          expect.arrayContaining([
            "#den-menu-btn",
            "header .den-brand",
            "header .den-scope",
            "#den-search",
            "header [data-den-report]",
            "#den-bell",
          ]),
        );
        for (const a of d.parts) {
          expect([a.sel, Math.round(a.w) >= 44]).toEqual([a.sel, true]);
          expect([a.sel, Math.round(a.h) >= 44]).toEqual([a.sel, true]);
          expect(Math.abs(a.mid - d.parts[0]!.mid)).toBeLessThanOrEqual(2);
        }
        const inOrder = [...d.parts].sort((a, b) => a.l - b.l);
        for (let i = 1; i < inOrder.length; i++)
          expect(inOrder[i]!.l).toBeGreaterThanOrEqual(inOrder[i - 1]!.r - 0.5);
        expect(d.company).toEqual(["12px", expect.any(String), 18]);
        expect(d.project).toEqual(["13px", "600", 18]);
        expect(d.clipped).toEqual([]);
        expect(d.envW).toBe(0);
        expect(d.countSeen).toBe(true);
        expect(d.countGap).toBeGreaterThanOrEqual(4);
        expect([d.bell.width, d.bell.height].map(Math.round)).toEqual([44, 44]);
        expect({
          left: d.count.left >= d.bell.left - 0.5,
          top: d.count.top >= d.bell.top - 0.5,
          right: d.count.right <= d.bell.right + 0.5,
          bottom: d.count.bottom <= d.bell.bottom + 0.5,
        }).toEqual({ left: true, top: true, right: true, bottom: true });
        for (const n of NAMES) expect(d.spoken).toContain(n);
        expect(d.sideways).toBeLessThanOrEqual(0);
        await p.context().close();
      }, 90_000);

  for (const name of BROWSERS)
    it(`${name}: a tap on the company opens the menu, which shows it in full`, async () => {
      const p = await open(browsers[name]!, "light", 390);
      const at = (await p.locator("#org-crumb").boundingBox())!;
      await p.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
      const menu = p.locator("#den-pop-ws");
      await menu.waitFor({ timeout: 10_000 });
      const shown = await menu.locator("[data-den-menu-org]").textContent();
      expect(shown).toBeTruthy();
      expect(await p.locator("#org-crumb").textContent()).toContain(shown!);
      await p.context().close();
    }, 90_000);

  for (const name of BROWSERS)
    it(`${name}: the theme switch is in the menu on a phone and back in the bar on a laptop`, async () => {
      const p = await open(browsers[name]!, "light", 390);
      const inBar = p.locator("header #appearance-btn");
      await expect(inBar.count()).resolves.toBe(0);
      await p.click("#den-menu-btn");
      const btn = p.locator("#den-rail #appearance-btn");
      await btn.waitFor({ timeout: 10_000 });
      const box = (await btn.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      const account = (await p
        .locator("#den-rail [data-den-account]")
        .boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(account.y + 1);
      await btn.click();
      await p.waitForFunction(
        () => document.querySelectorAll('[role="menuitemradio"]').length >= 3,
      );
      await p.keyboard.press("Escape");
      await p.setViewportSize({ width: 1280, height: 844 });
      await inBar.waitFor({ timeout: 10_000 });
      await p.context().close();
    }, 90_000);

  for (const name of BROWSERS)
    for (const width of [400, 480, 600])
      it(`${name} ${width} px: the logo link keeps its name, shown from 480 up`, async () => {
        const p = await open(browsers[name]!, "light", width);
        const title = p.locator('[data-nav-role="brand-title"]');
        const word = (await title.textContent())!.trim();
        const link = p.getByRole("link", { name: word, exact: true });
        await expect(link.count()).resolves.toBe(1);
        const box = (await title.boundingBox())!;
        expect(box.width > 1 && box.height > 1).toBe(width >= 480);
        const mark = (await link.boundingBox())!;
        const scope = (await p.locator("#ws-pill").boundingBox())!;
        expect(mark.x + mark.width).toBeLessThanOrEqual(scope.x + 1);
        await p.context().close();
      }, 90_000);
});
