import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { kitAsset, kitPage } from "./helpers/kit-shell.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const COMPANY = "Northwind Trading Company";
const PROJECT = "customer-portal-migration-2026";

let browser: Browser | null = null;

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
}, 30_000);
afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser] });
});

interface Names {
  company: string;
  project: string;
}

async function mount(width: number, names: Names | null): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width, height: 800 },
    reducedMotion: "reduce",
  });
  await ctx.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { pageErrors: string[] }).pageErrors = seen;
    window.addEventListener("error", (e) => void seen.push(e.message));
  });
  const p = await ctx.newPage();
  await p.route("http://den.test/**", async (r) => {
    const url = new URL(r.request().url());
    const kit = kitAsset(url.pathname);
    if (kit) return r.fulfill(kit);
    const script =
      /^\/page-frame\/ui\/(shell|page-token|toast-place)\.js$/.exec(
        url.pathname,
      );
    if (url.pathname === "/i18n/en.js")
      return r.fulfill({
        contentType: "text/javascript; charset=utf-8",
        path: path.join(
          process.cwd(),
          "src",
          "ui",
          "server",
          "public",
          "i18n",
          "en.js",
        ),
      });
    if (script)
      return r.fulfill({
        contentType: "text/javascript; charset=utf-8",
        path: path.join(
          process.cwd(),
          "src",
          "page-frame",
          "ui",
          `${script[1]}.js`,
        ),
      });
    if (url.pathname === "/api/settings")
      return r.fulfill({
        json: { features: {}, shell: { pins: [], collapsed: false } },
      });
    return r.fulfill({
      contentType: "text/html; charset=utf-8",
      body: kitPage(
        `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>:root { --mono: monospace; --sans: sans-serif; --display: sans-serif; }</style></head><body><div id="den-shell" data-page="services"></div><script src="/i18n/en.js"></script><script src="/page-frame/ui/shell.js"></script><main id="den-content">page</main></body></html>`,
      ),
    });
  });
  await p.goto("http://den.test/x");
  await p.waitForSelector("#den-rail a", { state: "attached" });
  if (names)
    await p.evaluate((n) => {
      (window as unknown as { fixtureNames: unknown }).fixtureNames = n;
      const shell = (
        window as unknown as {
          denShell: {
            setOrg(o: unknown): void;
            setWorkspaces(m: unknown): void;
          };
        }
      ).denShell;
      shell.setOrg({ id: "acme", title: n.company });
      shell.setWorkspaces({
        label: n.project,
        items: [],
        names: [],
        isDefault: true,
      });
    }, names);
  await p.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
  return p;
}

interface Part {
  shown: boolean;
  cut: boolean;
  left: number;
  right: number;
  top: number;
}

function measure(p: Page): Promise<Record<string, Part>> {
  return p.evaluate(() => {
    const names = (window as unknown as { fixtureNames: Names }).fixtureNames;
    const byId = (id: string) => document.getElementById(id);
    const word = (id: string, text: string) =>
      [...(byId(id)?.querySelectorAll<HTMLElement>("span") ?? [])].find(
        (e) => e.textContent === text,
      ) ?? null;
    const parts: Record<string, HTMLElement | null> = {
      companyCaption: word("org-crumb", "Company"),
      companyName: word("org-crumb", names.company),
      projectCaption: word("ws-pill", "Project"),
      projectName: word("ws-pill", names.project),
      envCaption: word("env-btn", "Env"),
      envName: word("env-btn", "local"),
      company: byId("org-crumb"),
      project: byId("ws-pill"),
      env: byId("env-btn"),
      search: byId("den-search"),
      chips: byId("version-pill")!.parentElement,
      brand: document.querySelector<HTMLElement>("#den-menu-btn + a"),
    };
    const out: Record<string, unknown> = {};
    for (const [key, el] of Object.entries(parts)) {
      const box = el?.getBoundingClientRect();
      const shown = !!box && box.width > 1 && box.height > 1;
      let cut = false;
      if (el && shown) {
        const text = document.createRange();
        text.selectNodeContents(el);
        cut = text.getBoundingClientRect().width > box!.width + 0.1;
        for (let up = el.parentElement; up; up = up.parentElement) {
          if (getComputedStyle(up).overflowX === "visible") continue;
          const clip = up.getBoundingClientRect();
          if (box!.right > clip.right + 1 || box!.left < clip.left - 1)
            cut = true;
        }
      }
      out[key] = {
        shown,
        cut,
        left: box?.left ?? 0,
        right: box?.right ?? 0,
        top: box?.top ?? 0,
      };
    }
    return out as Record<string, Part>;
  });
}

const LABELS = [
  "companyCaption",
  "companyName",
  "projectCaption",
  "projectName",
  "envCaption",
  "envName",
] as const;
const NAMES = ["companyName", "projectName", "envName"] as const;
const CAPTIONS = ["companyCaption", "projectCaption", "envCaption"] as const;

const hiddenOrCut = (m: Record<string, Part>, keys: readonly string[]) =>
  keys.filter((k) => !m[k]!.shown || m[k]!.cut);

function overlaps(m: Record<string, Part>): string[] {
  const order = ["brand", "company", "project", "env", "search", "chips"]
    .filter((k) => m[k]!.shown)
    .map((k) => [k, m[k]!] as const);
  return order
    .slice(1)
    .filter(([, b], i) => b.left < order[i]![1].right - 1)
    .map(([k]) => k);
}

describe("2749: the top bar shows full company and project names", () => {
  for (const width of [1280, 1024])
    it(`long names show in full at ${width}px and nothing overlaps`, async () => {
      if (!browser) return;
      const p = await mount(width, { company: COMPANY, project: PROJECT });
      const m = await measure(p);
      expect(hiddenOrCut(m, LABELS)).toEqual([]);
      expect(overlaps(m)).toEqual([]);
      expect(m.search!.shown).toBe(true);
      await p.context().close();
    });

  it("short names on a wide window: no caption or name is clipped", async () => {
    if (!browser) return;
    const p = await mount(1920, { company: "Acme", project: "All active" });
    const m = await measure(p);
    expect(hiddenOrCut(m, LABELS)).toEqual([]);
    await p.context().close();
  });

  it("the search gives way to an icon before a name is cut", async () => {
    if (!browser) return;
    const p = await mount(1024, { company: COMPANY, project: PROJECT });
    const wide = await mount(1920, { company: "Acme", project: "web" });
    const w = async (page: Page) => {
      const m = await measure(page);
      return m.search!.right - m.search!.left;
    };
    expect(await w(p)).toBeLessThan(await w(wide));
    expect(await p.isVisible("#den-search > span[aria-hidden]")).toBe(true);
    const hit = await p.$eval("#den-search", (el) => {
      const b = el.getBoundingClientRect();
      const at = document.elementFromPoint(
        b.x + b.width / 2,
        b.y + b.height / 2,
      );
      return el.contains(at);
    });
    expect(hit).toBe(true);
    await p.context().close();
    await wide.context().close();
  });

  it("narrower still, the captions go before any name is cut", async () => {
    if (!browser) return;
    const p = await mount(860, { company: COMPANY, project: PROJECT });
    const m = await measure(p);
    expect(CAPTIONS.filter((k) => m[k]!.shown)).toEqual([]);
    expect(hiddenOrCut(m, NAMES)).toEqual([]);
    expect(overlaps(m)).toEqual([]);
    await p.context().close();
  });

  it("a name that must be cut shows in full on hover", async () => {
    if (!browser) return;
    const long = "x".repeat(90);
    const p = await mount(740, { company: COMPANY, project: long });
    const m = await measure(p);
    expect(m.projectName!.cut).toBe(true);
    expect(overlaps(m)).toEqual([]);
    const name = p.locator("#ws-pill").getByText(long, { exact: true });
    expect(await name.getAttribute("title")).toBe(long);
    await p.context().close();
  });

  it("the captions come back when the window widens", async () => {
    if (!browser) return;
    const p = await mount(860, { company: COMPANY, project: PROJECT });
    await p.setViewportSize({ width: 1280, height: 800 });
    await p.waitForFunction(() =>
      [...document.getElementById("ws-pill")!.querySelectorAll("span")].some(
        (e) =>
          e.textContent === "Project" && e.getBoundingClientRect().width > 1,
      ),
    );
    expect(hiddenOrCut(await measure(p), LABELS)).toEqual([]);
    await p.context().close();
  });

  it("on a phone the names sit in the one row, spoken in full, and the search is a bare icon", async () => {
    if (!browser) return;
    const p = await mount(390, { company: COMPANY, project: PROJECT });
    const m = await measure(p);
    expect(m.companyName!.top).toBeLessThan(48);
    const spoken = await p.getAttribute("#ws-pill", "aria-label");
    expect(spoken).toContain(COMPANY);
    expect(spoken).toContain(PROJECT);
    expect(await p.isVisible("#den-search > span:not([aria-hidden])")).toBe(
      false,
    );
    const search = await p.$eval("#den-search", (el) => {
      const s = getComputedStyle(el);
      return [s.borderTopColor, s.backgroundColor];
    });
    expect(search).toEqual(["rgba(0, 0, 0, 0)", "rgba(0, 0, 0, 0)"]);
    const gap = await p.evaluate(
      () =>
        document.getElementById("den-content")!.getBoundingClientRect().top -
        document
          .getElementById("den-menu-btn")!
          .closest("header")!
          .getBoundingClientRect().bottom,
    );
    expect(gap).toBeGreaterThanOrEqual(0);
    await p.context().close();
  });

  it("marks the default project after its name", async () => {
    if (!browser) return;
    const p = await mount(1280, { company: COMPANY, project: PROJECT });
    const set = (isDefault: boolean) =>
      p.evaluate(
        (m) =>
          (
            window as unknown as {
              denShell: { setWorkspaces(m: unknown): void };
            }
          ).denShell.setWorkspaces(m),
        { label: PROJECT, items: [], names: [], isDefault },
      );
    await set(true);
    expect(await p.$$("#ws-pill [data-crumb-tag]")).toHaveLength(1);
    expect(
      await p.locator("#ws-pill").getByText(PROJECT, { exact: true }).count(),
    ).toBe(1);
    await set(false);
    expect(await p.$$("#ws-pill [data-crumb-tag]")).toHaveLength(0);
    await p.context().close();
  });
});

const VERSION = "v0.4.113-dev.1";

async function withWords(width: number, names: Names): Promise<Page> {
  const p = await mount(width, names);
  await p.evaluate((version) => {
    document.getElementById("den-status")!.lastElementChild!.textContent =
      "2 not checked";
    document.getElementById("version-pill")!.firstElementChild!.textContent =
      version;
    (window as unknown as { openChangelog: () => void }).openChangelog = () =>
      document.body.setAttribute("data-changelog", "open");
  }, VERSION);
  await p.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
  return p;
}

function cutOrWordless(p: Page): Promise<string[]> {
  return p.evaluate(() => {
    const out: string[] = [];
    const shown = (el: Element) => {
      const b = el.getBoundingClientRect();
      return b.width > 1 && b.height > 1;
    };
    for (const id of ["den-status", "den-runs"]) {
      const chip = document.getElementById(id)!;
      if (shown(chip) && !shown(chip.lastElementChild!)) out.push(id + ":bare");
    }
    const texts = [
      ["den-status", document.getElementById("den-status")!.lastElementChild!],
      ["den-runs", document.getElementById("den-runs")!.lastElementChild!],
      ["version", document.getElementById("version-pill")!.firstElementChild!],
    ] as const;
    for (const [key, el] of texts) {
      if (!shown(el)) continue;
      const box = el.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el);
      let cut = range.getBoundingClientRect().width > box.width + 0.5;
      for (let up = el.parentElement; up; up = up.parentElement) {
        if (getComputedStyle(up).overflowX === "visible") continue;
        const clip = up.getBoundingClientRect();
        if (box.right > clip.right + 1 || box.left < clip.left - 1) cut = true;
      }
      if (cut) out.push(key + ":cut");
    }
    return out;
  });
}

const SHORT = { company: "Acme", project: "All active" };
const LONG = { company: COMPANY, project: PROJECT };

describe("2749 design check: nothing in the top bar shows cut", () => {
  for (const width of [1280, 1024, 960, 860, 740, 390])
    for (const [kind, names] of [
      ["long", LONG],
      ["short", SHORT],
    ] as const)
      it(`${width}px, ${kind} names: chips and version are whole or gone`, async () => {
        if (!browser) return;
        const p = await withWords(width, names);
        expect(await cutOrWordless(p)).toEqual([]);
        await p.context().close();
      });

  for (const width of [1024, 390])
    it(`${width}px: the chips fold into one counted button that lists them`, async () => {
      if (!browser) return;
      const p = await withWords(width, LONG);
      const fold = p.locator("#den-chip-fold");
      expect(await p.isVisible("#den-status")).toBe(false);
      expect(await fold.getAttribute("data-count")).toBe("2");
      await fold.click();
      expect(await fold.getAttribute("aria-expanded")).toBe("true");
      expect(await p.isVisible("#den-status")).toBe(true);
      expect(await p.isVisible("#den-runs")).toBe(true);
      expect(await cutOrWordless(p)).toEqual([]);
      const inside = await p.$eval("#den-runs", (el) => {
        const b = el.getBoundingClientRect();
        return b.left >= 0 && b.right <= window.innerWidth;
      });
      expect(inside).toBe(true);
      await p.keyboard.press("Escape");
      expect(await fold.getAttribute("aria-expanded")).toBe("false");
      expect(await p.isVisible("#den-runs")).toBe(false);
      await p.context().close();
    });

  it("the folded button warns only when a folded chip is a real warning", async () => {
    if (!browser) return;
    const p = await withWords(1024, LONG);
    const settle = () =>
      p.evaluate(
        () =>
          new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(done)),
          ),
      );
    const tone = () => p.getAttribute("#den-chip-fold", "data-tone");
    const warnShape = () =>
      p.$eval("#den-chip-fold svg", (el) => el.innerHTML.includes("M12 3.5"));
    expect(await tone()).toBe("calm");
    expect(await warnShape()).toBe(false);
    await p.evaluate(() =>
      document.getElementById("den-status")!.classList.add("bad"),
    );
    await settle();
    expect(await tone()).toBe("warn");
    expect(await warnShape()).toBe(true);
    await p.evaluate(() =>
      document.getElementById("den-status")!.classList.remove("bad"),
    );
    await settle();
    expect(await tone()).toBe("calm");
    await p.evaluate(() => {
      document.getElementById("den-lock")!.hidden = false;
    });
    await settle();
    expect(await tone()).toBe("warn");
    await p.context().close();
  });

  it("the search and the theme button are drawn icons the size of the bell's", async () => {
    if (!browser) return;
    const p = await withWords(1280, SHORT);
    const size = (sel: string) =>
      p.$eval(sel, (el) => {
        const b = el.getBoundingClientRect();
        return [Math.round(b.width), Math.round(b.height)];
      });
    const bell = await size("#den-bell svg");
    expect(await size("#den-search .den-search-ic svg")).toEqual(bell);
    const [, appearanceHeight] = await size("#appearance-btn svg");
    expect(appearanceHeight).toBe(bell[1]);
    expect(
      await p.$$eval("#den-search, #appearance-btn", (els) =>
        els.some((el) => /[⌕◐▾]/.test(el.textContent ?? "")),
      ),
    ).toBe(false);
    await p.context().close();
  });

  it("the fold button leaves the page when the chips fit again", async () => {
    if (!browser) return;
    const p = await withWords(1024, LONG);
    expect(await p.locator("#den-chip-fold").count()).toBe(1);
    await p.setViewportSize({ width: 1920, height: 800 });
    await p.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        ),
    );
    expect(await p.locator("#den-chip-fold").count()).toBe(0);
    expect(await p.isVisible("#den-status")).toBe(true);
    await p.context().close();
  });

  it("chips that fit stay as chips", async () => {
    if (!browser) return;
    const p = await withWords(1920, SHORT);
    expect(await p.isVisible("#den-status")).toBe(true);
    expect(await p.locator("#den-chip-fold").count()).toBe(0);
    expect(await p.isVisible("#version-pill")).toBe(true);
    expect(await p.isVisible("[data-den-version]")).toBe(false);
    await p.context().close();
  });

  for (const width of [860, 390])
    it(`${width}px: a version with no room moves to the menu`, async () => {
      if (!browser) return;
      const p = await withWords(width, LONG);
      expect(await p.isVisible("#version-pill")).toBe(false);
      if (width < 720) await p.click("#den-menu-btn");
      const row = p.locator("[data-den-version]");
      expect(await row.isVisible()).toBe(true);
      expect(await row.getByText(VERSION, { exact: true }).count()).toBe(1);
      await row.click();
      expect(await p.getAttribute("body", "data-changelog")).toBe("open");
      await p.context().close();
    });

  it("a collapsed rail keeps the version as an icon that names it", async () => {
    if (!browser) return;
    const p = await withWords(860, LONG);
    await p.evaluate(() => document.body.classList.add("den-rail-collapsed"));
    const row = p.locator("[data-den-version]");
    const words = await row.getByText(VERSION, { exact: true }).boundingBox();
    expect(words!.width).toBeLessThanOrEqual(1);
    expect(await row.getAttribute("title")).toContain(VERSION);
    const inside = await row.evaluate(
      (el) =>
        el.getBoundingClientRect().right <=
        document.getElementById("den-rail")!.getBoundingClientRect().right,
    );
    expect(inside).toBe(true);
    await p.context().close();
  });

  it("Report gives up its word before the search gives up its words", async () => {
    if (!browser) return;
    const p = await withWords(1280, LONG);
    expect(await p.isVisible("#den-search > span:not([aria-hidden])")).toBe(
      true,
    );
    const report = await p.$eval(
      "[data-den-report] > span",
      (el) => el.getBoundingClientRect().width,
    );
    expect(report).toBeLessThanOrEqual(1);
    await p.context().close();
  });

  it("a search too narrow for its words is one icon button", async () => {
    if (!browser) return;
    const p = await withWords(1024, LONG);
    await p.evaluate(() => {
      document.querySelector(
        "#den-search > span:not([aria-hidden])",
      )!.textContent =
        "Search every project, agent, run, file and setting you can reach from here ".repeat(
          3,
        );
    });
    await p.waitForSelector("[data-search='icon']", { state: "attached" });
    expect(await p.isVisible("#den-search kbd")).toBe(false);
    expect(await p.isVisible("#den-search > span:not([aria-hidden])")).toBe(
      false,
    );
    expect(await p.getAttribute("#den-search", "title")).toContain("⌘K");
    const width = await p.$eval(
      "#den-search",
      (el) => el.getBoundingClientRect().width,
    );
    expect(width).toBeLessThanOrEqual(48);
    await p.context().close();
  });

  for (const width of [860, 390])
    it(`${width}px: the unread dot follows the version into the menu`, async () => {
      if (!browser) return;
      const p = await withWords(width, LONG);
      const unread = (on: boolean) =>
        p.evaluate((flag) => {
          document.getElementById("v-pip")!.style.display = flag
            ? "block"
            : "none";
        }, on);
      if (width < 720) await p.click("#den-menu-btn");
      const dot = p.locator("[data-den-version] [data-den-pip]");
      await unread(true);
      await dot.waitFor({ state: "visible" });
      await unread(false);
      await dot.waitFor({ state: "hidden" });
      await p.context().close();
    });

  for (const width of [1024, 390])
    it(`${width}px: the restart-waiting pill sits whole inside the bar with long names`, async () => {
      if (!browser) return;
      const p = await withWords(width, LONG);
      await p.evaluate(() => {
        const chips = document.getElementById("den-status")!.parentElement!;
        chips.insertAdjacentHTML(
          "beforeend",
          '<button id="stale-pill" class="stale-pill"><span aria-hidden="true">⚠</span><span class="stale-lbl"> Restart waiting · <b>Restart</b></span></button>',
        );
      });
      await p.evaluate(
        () =>
          new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(done)),
          ),
      );
      const fit = await p.evaluate(() => {
        const pill = document.getElementById("stale-pill")!;
        const b = pill.getBoundingClientRect();
        const bar = document.querySelector("header")!.getBoundingClientRect();
        const text = document.createRange();
        text.selectNodeContents(pill);
        return {
          inside: b.left >= bar.left - 1 && b.right <= bar.right + 1,
          whole: text.getBoundingClientRect().width <= b.width + 0.5,
          page: document.documentElement.scrollWidth <= window.innerWidth,
        };
      });
      expect(fit).toEqual({ inside: true, whole: true, page: true });
      expect(await cutOrWordless(p)).toEqual([]);
      await p.context().close();
    });

  it("on a phone the project name opens the project menu", async () => {
    if (!browser) return;
    const p = await withWords(390, LONG);
    await p.click("#ws-pill");
    expect(await p.getAttribute("#ws-pill", "aria-expanded")).toBe("true");
    const shown = await p.$eval("#ws-pill", (el) => {
      const menu = document.getElementById(el.getAttribute("aria-controls")!)!;
      const b = menu.getBoundingClientRect();
      return b.width > 1 && b.height > 1 && b.left >= 0 && b.right <= 390;
    });
    expect(shown).toBe(true);
    await p.context().close();
  });

  it("fitting raises no page error as the window changes width", async () => {
    if (!browser) return;
    const p = await mount(1280, { company: COMPANY, project: PROJECT });
    for (const width of [1024, 960, 800, 390, 720, 1024, 1280]) {
      await p.setViewportSize({ width, height: 800 });
      await p.evaluate(
        () =>
          new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(done)),
          ),
      );
    }
    expect(
      await p.evaluate(
        () => (window as unknown as { pageErrors: string[] }).pageErrors,
      ),
    ).toEqual([]);
    await p.context().close();
  });

  const SHOTS = process.env.DEN_SHOTS_DIR;
  const LONG_NAMES = { company: COMPANY, project: PROJECT };
  for (const width of [1280, 1024, 960, 390])
    for (const [label, names] of [
      ["long", LONG_NAMES],
      ["short", SHORT],
    ] as const)
      for (const mode of ["light", "dark"])
        it(`shot: ${width}px, ${label} names, ${mode}`, async () => {
          if (!browser || !SHOTS) return;
          const p = await mount(width, names);
          await p.evaluate((m) => {
            document.documentElement.dataset.mode = m;
          }, mode);
          await p.evaluate(
            () =>
              new Promise((done) =>
                requestAnimationFrame(() => requestAnimationFrame(done)),
              ),
          );
          const bottom = await p.$eval("header", (e) =>
            Math.ceil(e.getBoundingClientRect().bottom),
          );
          await p.screenshot({
            path: path.join(SHOTS, `topbar-${width}-${label}-${mode}.png`),
            clip: { x: 0, y: 0, width, height: bottom + 8 },
          });
          await p.context().close();
        });
});
