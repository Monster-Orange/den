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

const LONG_TITLE =
  "Settings: group rows by level, This Den, All projects, then each project, and keep the Settings for switcher the same as Hub's everywhere";

const PAGE = (mode: string) => `<!doctype html>
<html lang="en"${mode ? ` data-mode="${mode}"` : ""}><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="/tokens.css"><link rel="stylesheet" href="/base.css">
<link rel="stylesheet" href="/button.css"><link rel="stylesheet" href="/list-row.css">
<style>body { margin: 0; background: var(--bg); color: var(--text); }
#side { width: 360px; box-sizing: border-box; padding: 12px; display: grid; grid-template-columns: 1fr; }
.pill { display: inline-flex; padding: 1px 7px; border-radius: 999px; border: 1px solid var(--border); white-space: nowrap; }</style></head>
<body><aside id="side"></aside><aside id="thin" style="width:200px;display:grid;grid-template-columns:1fr"></aside><main id="wide"></main>
<script type="module">
import { listRowsHtml } from "/list-row.js";
const pill = (t) => '<span class="pill">' + t + '</span>';
const rows = [
  { title: ${JSON.stringify(LONG_TITLE)}, href: "/r/1", attrs: { "data-t": "long" }, kind: pill("Doc"), ref: "Monster-Orange/den#2140",
    badges: [pill("Approved v10 · v11 not reviewed"), pill("P1")], reason: "Mentioned by hub-design in the Settings map v5 review thread",
    end: '<button class="den-btn ghost sm" type="button">Remove</button>' },
  { title: "Short", href: "/r/2", badges: [pill("a"), pill("b"), pill("c"), pill("d"), pill("e")] },
];
document.getElementById("side").innerHTML = listRowsHtml(rows, { label: "Related" });
document.getElementById("thin").innerHTML = listRowsHtml(rows, { label: "Thin" });
document.getElementById("wide").innerHTML = listRowsHtml(rows, { label: "All" });
window.ready = true;
</script></body></html>`;

async function openPage(browser: Browser, o: { mode?: string; width?: number } = {}): Promise<Page> {
  const ctx = await browser.newContext({
    viewport: { width: o.width ?? 1280, height: 800 },
    colorScheme: o.mode === "dark" ? "dark" : "light",
  });
  const p = await ctx.newPage();
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/") return r.fulfill({ contentType: "text/html", body: PAGE(o.mode ?? "") });
    const f = u.pathname.slice(1);
    if (/^[a-z-]+\.(js|css)$/.test(f) && fs.existsSync(path.join(SRC, f)))
      return r.fulfill({
        contentType: f.endsWith(".css") ? "text/css" : "text/javascript",
        body: fs.readFileSync(path.join(SRC, f), "utf-8"),
      });
    return r.fulfill({ status: 404, body: "" });
  });
  await p.goto(`${ORIGIN}/`);
  await p.waitForFunction(() => (window as { ready?: boolean }).ready === true, null, { timeout: 10_000 });
  return p;
}

const measure = (p: Page, sel: string) =>
  p.evaluate(([s, title]) => {
    const row = document.querySelector(`${s} [data-t="long"]`) as HTMLElement;
    const spans = [...row.querySelectorAll("span")];
    const t = spans.find((x) => x.textContent === title) as HTMLElement;
    const end = row.querySelector("button")!.parentElement as HTMLElement;
    const why = spans.find((x) => x.textContent!.startsWith("Mentioned by")) as HTMLElement;
    const meta = spans.find((x) => x.textContent === "P1")!.parentElement as HTMLElement;
    const lh = parseFloat(getComputedStyle(t).lineHeight);
    return {
      rowW: row.clientWidth,
      rowScroll: row.scrollWidth,
      titleW: t.getBoundingClientRect().width,
      titleLines: Math.round(t.getBoundingClientRect().height / lh),
      endVisible: end.getBoundingClientRect().right <= row.getBoundingClientRect().right + 1,
      endUnder: end.getBoundingClientRect().top >= why.getBoundingClientRect().bottom - 1,
      badgeFits: [...meta.children].every((b) => b.getBoundingClientRect().right <= row.getBoundingClientRect().right + 1),
      pageScroll: document.documentElement.scrollWidth > innerWidth,
    };
  }, [sel, LONG_TITLE] as const);

const lum = (rgb: string) => {
  const [r, g, b] = (rgb.match(/[\d.]+/g) ?? []).slice(0, 3).map((v) => {
    const c = Number(v) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

for (const engine of ["chromium", "webkit"])
  describe(`den-ui list row (${engine})`, () => {
    const skip = () => !browsers[engine];

    it("a long badge and Remove in a 360 px side panel leave the title readable", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!);
      const m = await measure(p, "#side");
      expect(m.titleW).toBeGreaterThan(m.rowW * 0.5);
      expect(m.titleLines).toBeLessThanOrEqual(2);
      expect(m.rowScroll).toBeLessThanOrEqual(m.rowW);
      expect(m.endVisible).toBe(true);
      expect(m.endUnder).toBe(true);
      await p.context().close();
    });

    it("in a 200 px panel the long badge wraps inside the row and Remove sits under it", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!);
      const m = await measure(p, "#thin");
      expect(m.badgeFits).toBe(true);
      expect(m.rowScroll).toBeLessThanOrEqual(m.rowW);
      expect(m.titleW).toBeGreaterThan(m.rowW * 0.5);
      expect(m.endUnder).toBe(true);
      await p.context().close();
    });

    it("holds at 390 px with no sideways scroll", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!, { width: 390 });
      const m = await measure(p, "#wide");
      expect(m.pageScroll).toBe(false);
      expect(m.titleLines).toBeLessThanOrEqual(2);
      expect(m.titleW).toBeGreaterThan(m.rowW * 0.5);
      await p.context().close();
    });

    it("reads in the dark theme: title and muted lines keep their contrast", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!, { mode: "dark" });
      const c = await p.evaluate(() => {
        const bg = getComputedStyle(document.body).backgroundColor;
        const col = (s: string) => getComputedStyle(document.querySelector(`#side ${s}`) as Element).color;
        return { bg, title: col(".den-lrow-t"), ref: col(".den-lrow-ref"), why: col(".den-lrow-why"), more: col(".den-lrow-more") };
      });
      expect(lum(c.bg)).toBeLessThan(0.2);
      expect(contrast(c.title, c.bg)).toBeGreaterThanOrEqual(7);
      for (const k of ["ref", "why", "more"] as const) expect(contrast(c[k], c.bg)).toBeGreaterThanOrEqual(4.5);
      await p.context().close();
    });
  });
