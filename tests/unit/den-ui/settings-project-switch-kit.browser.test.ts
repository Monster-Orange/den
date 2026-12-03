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
</head><body><a id="gear" href="/home?settings=general&project=pa">Settings</a>
<script type="module">
import { mountSettingsShell } from "/settings-shell.js";
const PROJECTS = [{ id: "pa", label: "Alpha" }, { id: "pb", label: "Beta" }];
const spec = (pane, project) => ({
  kind: "settings", title: "Settings", base: "/", closeHref: "/", current: pane || "general",
  nav: {
    levels: [{ id: "den", label: "This Den", panes: [{ id: "access", title: "Access", terms: "passkeys allow list", href: "/home?settings=access" }] }],
    projects: { label: "Projects", items: PROJECTS, panes: [{ id: "general", title: "General" }, { id: "agents", title: "Agents" }], href: "/home?settings={pane}&project={project}" },
    level: "project", project,
  },
  panes: ["general", "agents"].map((id) => ({ id, title: id === "general" ? "General" : "Agents", rows: [{ kind: "note", id: "n-" + id, html: '<p data-of="' + id + ":" + project + '">' + id + "</p>" }] })),
});
window.srcCalls = 0;
window.shell = mountSettingsShell({ kind: "settings", openers: "#gear", words: { title: "Settings" }, src: async (pane, ctx) => {
  window.srcCalls++;
  if (window.gate) await window.gate;
  return spec(pane, ctx.project);
} });
window.ready = true;
</script></body></html>`;

async function openPage(browser: Browser, o: { gated?: boolean } = {}): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, reducedMotion: "reduce" });
  const p = await ctx.newPage();
  await p.addInitScript(() => {
    const w = window as unknown as { live: number };
    const on = new Set<unknown>();
    Object.defineProperty(w, "live", { get: () => on.size });
    const add = EventTarget.prototype.addEventListener;
    const drop = EventTarget.prototype.removeEventListener;
    const counts = (t: EventTarget, type: string, o: unknown) => t === document && type === "submit" && (o === true || (typeof o === "object" && !!o && (o as { capture?: boolean }).capture === true));
    EventTarget.prototype.addEventListener = function (type: string, fn: EventListenerOrEventListenerObject | null, o?: boolean | AddEventListenerOptions) {
      if (counts(this, type, o)) on.add(fn);
      return add.call(this, type, fn, o);
    };
    EventTarget.prototype.removeEventListener = function (type: string, fn: EventListenerOrEventListenerObject | null, o?: boolean | EventListenerOptions) {
      if (counts(this, type, o)) on.delete(fn);
      return drop.call(this, type, fn, o);
    };
  });
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const u = new URL(r.request().url());
    const f = u.pathname.slice(1);
    if (/^[a-z-]+\.(js|css)$/.test(f) && fs.existsSync(path.join(SRC, f)))
      return r.fulfill({ contentType: f.endsWith(".css") ? "text/css" : "text/javascript", body: fs.readFileSync(path.join(SRC, f), "utf-8") });
    return r.fulfill({ contentType: "text/html", body: PAGE });
  });
  if (o.gated) await p.addInitScript(() => {
    const w = window as unknown as { gate: Promise<void>; release: () => void };
    w.gate = new Promise((r) => (w.release = r));
  });
  await p.goto(`${ORIGIN}/home?settings=general&project=pa`);
  if (!o.gated) await p.locator('[data-of="general:pa"]').waitFor({ timeout: 10_000 });
  return p;
}

for (const engine of ["chromium", "webkit"])
  describe(`den-ui settings: switching project (${engine})`, () => {
    const skip = () => !browsers[engine];

    it("ArrowDown in the side tree moves to the next section and shows it, with no new history entry", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!);
      const before = await p.evaluate(() => history.length);
      await p.locator('dialog[open] nav a[data-pane="general"]').focus();
      await p.keyboard.press("ArrowDown");
      await p.locator('[data-of="agents:pa"]').waitFor({ timeout: 5_000 });
      expect(await p.evaluate(() => (document.activeElement as HTMLElement).dataset.pane)).toBe("agents");
      expect(new URL(p.url()).searchParams.get("settings")).toBe("agents");
      expect(await p.evaluate(() => history.length)).toBe(before);
      await p.context().close();
    });

    it("the loading frame shows the host's title", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!, { gated: true });
      const skel = p.locator("dialog#dn-skel[open]");
      await skel.waitFor({ timeout: 10_000 });
      expect((await skel.locator("h2").textContent())?.trim()).toBe("Settings");
      await p.evaluate(() => (window as unknown as { release: () => void }).release());
      await p.locator('[data-of="general:pa"]').waitFor({ timeout: 10_000 });
      await p.context().close();
    });

    it("closing Settings and opening it again from the gear builds nothing new", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!);
      const first = await p.evaluate(() => (window as unknown as { srcCalls: number }).srcCalls);
      await p.keyboard.press("Escape");
      await p.locator("dialog[open]").waitFor({ state: "detached", timeout: 5_000 }).catch(() => undefined);
      expect(await p.locator("dialog[open]").count()).toBe(0);
      await p.locator("#gear").click();
      await p.locator('dialog[open] [data-of="general:pa"]').waitFor({ timeout: 5_000 });
      expect(await p.evaluate(() => (window as unknown as { srcCalls: number }).srcCalls)).toBe(first);
      await p.context().close();
    });

    it("the side search finds another level's section by its words, not only its title", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!);
      await p.locator('dialog[open] input[type="search"][id$="-q"]').fill("passkeys");
      const access = p.locator('dialog[open] nav a[data-dn-to="den"]', { hasText: "Access" });
      expect(await access.isVisible()).toBe(true);
      await p.locator('dialog[open] input[type="search"][id$="-q"]').fill("zzz-nothing");
      expect(await access.isVisible()).toBe(false);
      await p.context().close();
    });

    it("keeps the same open dialog: no close, no frame without it, and the URL follows", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!);
      await p.evaluate(() => {
        const w = window as unknown as { first: Element; closes: number; gaps: number; watching: boolean };
        w.first = document.querySelector("dialog[open]")!;
        w.closes = 0;
        w.gaps = 0;
        w.watching = true;
        w.first.addEventListener("close", () => w.closes++);
        const tick = () => {
          if (!w.watching) return;
          if (!document.querySelector("dialog[open]")) w.gaps++;
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      await p.getByRole("button", { name: /Beta/ }).click();
      await p.locator('[data-of="general:pb"]').waitFor({ timeout: 5_000 });
      const got = await p.evaluate(() => {
        const w = window as unknown as { first: Element; closes: number; gaps: number; watching: boolean };
        w.watching = false;
        const now = document.querySelector("dialog[open]");
        return { same: now === w.first, closes: w.closes, gaps: w.gaps, focusInside: !!now?.contains(document.activeElement) };
      });
      expect(got).toEqual({ same: true, closes: 0, gaps: 0, focusInside: true });
      expect(new URL(p.url()).searchParams.get("project")).toBe("pb");
      await p.context().close();
    });

    it("closing Settings and opening a fresh one again and again leaves no listener behind", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!);
      const live = () => p.evaluate(() => (window as unknown as { live: number }).live);
      const before = await live();
      for (let i = 0; i < 3; i++) {
        await p.evaluate(async () => {
          const s = (window as unknown as { shell: { close: () => void; reset: () => void; open: (pane: string) => Promise<unknown> } }).shell;
          s.close();
          await new Promise((r) => setTimeout(r, 50));
          s.reset();
          await s.open("general");
        });
        await p.locator('[data-of="general:pa"]').waitFor({ timeout: 5_000 });
      }
      expect(await live()).toBe(before);
      await p.context().close();
    });
  });
