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

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${["tokens", "base", "dialog", "button", "dialog-nav", "settings-shell", "switch", "setting-row"].map((c) => `<link rel="stylesheet" href="/${c}.css">`).join("")}
</head><body>
<a id="pa" data-nav="settings" href="/home?settings=general&project=pa">pa</a>
<a id="pb" data-nav="settings" href="/home?settings=general&project=pb">pb</a>
<script type="module">
import { mountSettingsShell } from "/settings-shell.js";
const PROJECTS = [{ id: "pa", label: "Alpha" }, { id: "pb", label: "Beta" }];
const spec = (pane, project) => ({
  kind: "settings", title: "Settings", base: "/", closeHref: "/", current: pane || "general",
  nav: {
    levels: [],
    projects: { label: "Projects", items: PROJECTS, panes: [{ id: "general", title: "General" }], href: "/home?settings={pane}&project={project}" },
    level: "project", project,
  },
  panes: [{ id: "general", title: "General", rows: [{ kind: "note", id: "n", html: '<p data-of="' + project + '">x</p>' }] }],
});
window.built = [];
window.held = null;
window.broken = false;
window.shell = mountSettingsShell({ kind: "settings", src: async (pane, ctx) => {
  window.built.push(ctx.project);
  if (window.held) await window.held;
  if (window.broken) throw new Error("down");
  return spec(pane, ctx.project);
} });
window.hold = () => { window.held = new Promise((r) => { window.release = () => { window.held = null; r(); }; }); };
window.blanks = 0;
new MutationObserver(() => {
  const d = document.querySelector("dialog[open]");
  if (window.watch && (!d || d.id === "dn-skel" || !d.querySelector("[data-of]"))) window.blanks++;
}).observe(document.body, { subtree: true, childList: true, attributes: true });
window.ready = true;
</script></body></html>`;

type W = {
  built: string[];
  shell: { open(pane: string, o: object): Promise<void> };
  hold(): void;
  release(): void;
  watch: boolean;
  blanks: number;
  ready: boolean;
};

async function openPage(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 860 },
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const f = new URL(r.request().url()).pathname.slice(1);
    if (/^[a-z-]+\.(js|css)$/.test(f) && fs.existsSync(path.join(SRC, f)))
      return r.fulfill({
        contentType: f.endsWith(".css") ? "text/css" : "text/javascript",
        body: fs.readFileSync(path.join(SRC, f), "utf-8"),
      });
    return r.fulfill({ contentType: "text/html", body: PAGE });
  });
  await p.goto(`${ORIGIN}/home`);
  await p.waitForFunction(() => (window as unknown as W).ready);
  return p;
}

const dialog = (p: Page) => p.locator("dialog[open]");
const shows = (p: Page, project: string) =>
  p.locator(`dialog[open] [data-of="${project}"]`);
const built = (p: Page) => p.evaluate(() => (window as unknown as W).built);

async function openThenClose(p: Page): Promise<void> {
  await p.locator("#pa").click();
  await shows(p, "pa").waitFor();
  await p.keyboard.press("Escape");
  await dialog(p).waitFor({ state: "detached" });
}

describe.each(["chromium", "webkit"])(
  "a Settings dialog is kept for the next open (issue 2473, %s)",
  (engine) => {
    const run = async (fn: (p: Page) => Promise<void>) => {
      const b = browsers[engine];
      if (!b) return;
      const p = await openPage(b);
      try {
        await fn(p);
      } finally {
        await p.context().close();
      }
    };

    it("a second open is ready and not busy within 500 ms, and builds nothing", () =>
      run(async (p) => {
        await openThenClose(p);
        await p.evaluate(() => (window as unknown as W).hold());
        await p.locator("#pa").click();
        await shows(p, "pa").waitFor({ timeout: 500 });
        expect(await dialog(p).getAttribute("aria-busy")).toBeNull();
        expect(await built(p)).toEqual(["pa"]);
      }));

    it("a link to another project shows the kept copy at once, inert and busy, then that project's", () =>
      run(async (p) => {
        await openThenClose(p);
        await p.evaluate(() => (window as unknown as W).hold());
        await p.locator("#pb").click();
        await shows(p, "pa").waitFor({ timeout: 500 });
        await p.evaluate(() => void ((window as unknown as W).watch = true));
        expect(await dialog(p).getAttribute("aria-busy")).toBe("true");
        expect(await p.locator("dialog[open] [inert]").count()).toBe(1);
        await p.evaluate(() => (window as unknown as W).release());
        await shows(p, "pb").waitFor();
        expect(await dialog(p).getAttribute("aria-busy")).toBeNull();
        expect(await p.locator("dialog[open] [inert]").count()).toBe(0);
        expect(await p.evaluate(() => (window as unknown as W).blanks)).toBe(0);
        expect(await built(p)).toEqual(["pa", "pb"]);
      }));

    it("closed before the refresh lands, the next open asks again", () =>
      run(async (p) => {
        await openThenClose(p);
        await p.evaluate(() => (window as unknown as W).hold());
        await p.locator("#pb").click();
        await shows(p, "pa").waitFor({ timeout: 500 });
        await p.keyboard.press("Escape");
        await dialog(p).waitFor({ state: "detached" });
        await p.evaluate(() => (window as unknown as W).release());
        await p.locator("#pb").click();
        await shows(p, "pb").waitFor();
        expect(await dialog(p).getAttribute("aria-busy")).toBeNull();
      }));

    it("a refresh that fails leaves the kept copy usable, under its own project in the address", () =>
      run(async (p) => {
        await openThenClose(p);
        await p.evaluate(
          () => void ((window as unknown as { broken: boolean }).broken = true),
        );
        await p.locator("#pb").click();
        await p.waitForFunction(
          () => (window as unknown as W).built.length === 2,
        );
        await p
          .locator('dialog[open]:not([aria-busy]) [data-of="pa"]')
          .waitFor();
        expect(await p.locator("dialog[open] [inert]").count()).toBe(0);
        expect(new URL(p.url()).searchParams.get("project")).toBe("pa");
      }));

    it("with reduced motion, a row marked from search loses the mark after the flash's time", () =>
      run(async (p) => {
        await p.locator("#pa").click();
        await shows(p, "pa").waitFor();
        await p.evaluate(() =>
          (window as unknown as W).shell.open("general", {
            entry: "n",
            ctx: { project: "pa" },
          }),
        );
        const marked = (on: boolean) =>
          p.waitForFunction(
            (want) =>
              document
                .querySelector('dialog[open] [data-entry="n"]')
                ?.classList.contains("dn-flash") === want,
            on,
            { timeout: 5000 },
          );
        await marked(true);
        await marked(false);
        expect(
          await p
            .locator('dialog[open] [data-entry="n"]')
            .evaluate((e) => e.classList.contains("dn-flash")),
        ).toBe(false);
      }));
  },
);
