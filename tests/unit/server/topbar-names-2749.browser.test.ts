import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { kitAsset, kitPage } from "./helpers/kit-shell.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const SHELL = fs.readFileSync(
  path.join(process.cwd(), "src", "page-frame", "ui", "shell.js"),
  "utf-8",
);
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
  const p = await ctx.newPage();
  await p.route("http://den.test/**", async (r) => {
    const url = new URL(r.request().url());
    const kit = kitAsset(url.pathname);
    if (kit) return r.fulfill(kit);
    if (url.pathname === "/page-frame/ui/shell.js")
      return r.fulfill({
        contentType: "text/javascript; charset=utf-8",
        body: SHELL,
      });
    if (url.pathname === "/api/settings")
      return r.fulfill({
        json: { features: {}, shell: { pins: [], collapsed: false } },
      });
    return r.fulfill({
      contentType: "text/html; charset=utf-8",
      body: kitPage(
        `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>:root { --mono: monospace; --sans: sans-serif; --display: sans-serif; }</style></head><body><div id="den-shell" data-page="services"></div><script src="/page-frame/ui/shell.js"></script><main id="den-content">page</main></body></html>`,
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

  it("the search gives way to icon and shortcut before a name is cut", async () => {
    if (!browser) return;
    const p = await mount(1024, { company: COMPANY, project: PROJECT });
    const wide = await mount(1920, { company: "Acme", project: "web" });
    const w = async (page: Page) => {
      const m = await measure(page);
      return m.search!.right - m.search!.left;
    };
    expect(await w(p)).toBeLessThan(await w(wide));
    expect(await p.isVisible("#den-search kbd")).toBe(true);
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

  it("on a phone the names take their own line and the search is a bare icon", async () => {
    if (!browser) return;
    const p = await mount(390, { company: COMPANY, project: PROJECT });
    const m = await measure(p);
    expect(hiddenOrCut(m, ["companyName", "projectName"])).toEqual([]);
    expect(m.companyName!.top).toBeGreaterThan(m.search!.top + 20);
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
    expect(await p.$$("#ws-pill [data-default-tag]")).toHaveLength(1);
    expect(
      await p.locator("#ws-pill").getByText(PROJECT, { exact: true }).count(),
    ).toBe(1);
    await set(false);
    expect(await p.$$("#ws-pill [data-default-tag]")).toHaveLength(0);
    await p.context().close();
  });
});
