import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page, Route } from "playwright";
import { settingStateText } from "../../../packages/den-ui/src/setting-row.js";
import { settingsContract } from "../../../packages/den-ui/src/settings-contract.js";
import { settingsShellHtml } from "../../../packages/den-ui/src/settings-shell.js";
import { STRINGS } from "../../../packages/den-ui/src/strings.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const SRC = path.join(__dirname, "../../../packages/den-ui/src");
const ORIGIN = "http://kit.test";
const ENGINES = ["chromium", "webkit"] as const;
const LANGS = ["en", "es", "ja"] as const;
const browsers: Record<string, Browser> = {};

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    for (const name of ENGINES) browsers[name] = await launchBrowser(pw[name]);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: Object.values(browsers) });
}, 60_000);

type Spec = Parameters<typeof settingsShellHtml>[0];
const word = (lang: string, key: string): string => (STRINGS as unknown as Record<string, Record<string, string>>)[lang]![key]!;

const spec = (pane: string, lang: string) =>
  ({
    kind: "settings",
    lang,
    title: "Settings",
    base: "/",
    closeHref: "/",
    current: pane,
    nav: {
      levels: [{ id: "den", label: "Den", panes: [{ id: "access", title: "Access", terms: "Passkeys Allowlist", href: "/home?settings=access" }] }],
      projects: {
        label: "Projects",
        items: [{ id: "pa", label: "Alpha" }],
        panes: [{ id: "general", title: "General" }, { id: "agents", title: "Agents" }],
        href: "/home?settings={pane}&project={project}",
      },
      level: "project",
      project: "pa",
    },
    panes: [
      {
        id: "general",
        title: "General",
        rows: [
          { kind: "form", id: "nm", label: "Name", action: "/post/nm", submit: "Save", rows: [{ kind: "text", id: "nm.v", label: "Name", value: "a" }] },
          { kind: "form", id: "rl", label: "Role", action: "/post/rl", submit: "Save", cancel: {}, aside: { label: "Reset", danger: false }, rows: [{ kind: "text", id: "rl.v", label: "Role", value: "" }] },
          { kind: "text", id: "key", label: "Key", value: "k-123", readOnly: true, copy: true },
        ],
      },
      { id: "agents", title: "Agents", rows: [{ kind: "note", id: "n-agents", html: "<p data-of=\"agents\">2</p>" }] },
    ],
  }) as unknown as Spec;

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${["tokens", "base", "dialog", "button", "dialog-nav", "settings-shell", "switch", "setting-row", "setting-field"].map((c) => `<link rel="stylesheet" href="/${c}.css">`).join("")}
</head><body>
<script type="module">
import { mountSettingsShell } from "/settings-shell.js";
const lang = new URL(location.href).searchParams.get("lang") || "en";
const held = new URL(location.href).searchParams.has("held");
window.shell = mountSettingsShell({ kind: "settings", words: { title: "titled-" + lang }, src: async (pane) => {
  if (held) await new Promise(() => {});
  return (await fetch("/spec?pane=" + (pane || "general") + "&lang=" + lang)).json();
} });
window.shell.open("general");
</script></body></html>`;

async function openPage(browser: Browser, lang = "en", o: { width?: number; held?: boolean } = {}): Promise<{ p: Page; posts: string[] }> {
  const ctx = await browser.newContext({ viewport: { width: o.width ?? 1280, height: 860 }, reducedMotion: "reduce" });
  const p = await ctx.newPage();
  await p.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => undefined } });
  });
  const posts: string[] = [];
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/spec") return r.fulfill({ contentType: "application/json", body: JSON.stringify(spec(u.searchParams.get("pane")!, u.searchParams.get("lang")!)) });
    if (u.pathname.startsWith("/post/")) {
      posts.push(r.request().postData() ?? "");
      return r.fulfill({ contentType: "text/html", body: settingsShellHtml(spec("general", lang)) });
    }
    const f = u.pathname.slice(1);
    if (/^[a-z-]+\.(js|css)$/.test(f) && fs.existsSync(path.join(SRC, f)))
      return r.fulfill({ contentType: f.endsWith(".css") ? "text/css" : "text/javascript", body: fs.readFileSync(path.join(SRC, f), "utf-8") });
    return r.fulfill({ contentType: "text/html", body: PAGE });
  });
  await p.goto(`${ORIGIN}/home?settings=general&lang=${lang}${o.held ? "&held" : ""}`);
  await p.locator(o.held ? "dialog#dn-skel[open]" : 'dialog[open] [data-entry="key"]').waitFor({ timeout: 10_000 });
  return { p, posts };
}

const status = (p: Page, entry: string, text: string) =>
  p
    .locator(`dialog[open] [data-entry="${entry}"] [role="status"][aria-live="polite"]`)
    .filter({ hasText: new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) })
    .waitFor({ state: "attached", timeout: 10_000 });

for (const engine of ENGINES)
  describe(`den-ui settings: the preview's pieces (${engine})`, () => {
    const skip = () => !browsers[engine];

    it("search finds another level's section by its terms", async () => {
      if (skip()) return;
      const { p } = await openPage(browsers[engine]!);
      const other = p.locator('dialog[open] [data-dn-to="den"]');
      const search = p.locator("dialog[open]").getByRole("searchbox");
      await search.fill("passkeys");
      expect(await other.isVisible()).toBe(true);
      await search.fill("zzz");
      expect(await other.isVisible()).toBe(false);
      await p.context().close();
    });

    for (const lang of LANGS)
      it(`${lang}: a form that loses its connection says it is retrying and retries in place`, async () => {
        if (skip()) return;
        const { p, posts } = await openPage(browsers[engine]!, lang);
        await p.evaluate(() => ((window as unknown as { stay: number }).stay = 1));
        let down = 2;
        await p.route(`${ORIGIN}/post/**`, (r: Route) => (down-- > 0 ? r.abort("internetdisconnected") : r.fallback()));
        const input = p.locator('dialog[open] form[data-entry="nm"] input');
        await input.fill("renamed");
        await p.locator('dialog[open] form[data-entry="nm"] button[type="submit"]').click();
        await status(p, "nm", word(lang, "kit.savestate.error"));
        expect(await input.inputValue()).toBe("renamed");
        expect(await p.locator('form[data-entry="nm"] [data-dn-save]').count()).toBe(0);
        await status(p, "nm", settingStateText("saved", lang));
        expect(down).toBeLessThan(0);
        expect(posts).toHaveLength(1);
        expect(posts[0]).toContain("renamed");
        expect(await p.evaluate(() => (window as unknown as { stay?: number }).stay)).toBe(1);
        await p.context().close();
      }, 30_000);

    for (const lang of LANGS)
      it(`${lang}: Copy announces that it copied, and says when it couldn't`, async () => {
        if (skip()) return;
        const { p } = await openPage(browsers[engine]!, lang);
        const button = p.locator("dialog[open] button[data-den-copy]");
        await button.click();
        await status(p, "key", word(lang, "kit.verb.copied"));
        expect(await button.textContent()).toBe(word(lang, "kit.verb.copied"));
        await p.evaluate(() => {
          Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: () => Promise.reject(new Error("denied")) } });
          (document as unknown as { execCommand: () => boolean }).execCommand = () => false;
        });
        await button.click();
        await status(p, "key", word(lang, "kit.verb.copyFailed"));
        expect(await button.textContent()).toBe(word(lang, "kit.verb.copyFailed"));
        await p.context().close();
      });

    it("arrow keys in the side tree pick the section, with no new history entry", async () => {
      if (skip()) return;
      const { p } = await openPage(browsers[engine]!);
      const before = await p.evaluate(() => history.length);
      await p.locator('dialog[open] nav [data-pane="general"]').focus();
      await p.keyboard.press("ArrowDown");
      await p.locator('dialog[open] [data-of="agents"]').waitFor({ timeout: 5_000 });
      expect(await p.locator('dialog[open] nav [aria-current="true"]').getAttribute("data-pane")).toBe("agents");
      expect(new URL(p.url()).searchParams.get("settings")).toBe("agents");
      expect(await p.evaluate(() => history.length)).toBe(before);
      await p.context().close();
    });

    for (const lang of LANGS)
      it(`${lang}: the loading frame carries the host's title`, async () => {
        if (skip()) return;
        const { p } = await openPage(browsers[engine]!, lang, { held: true });
        expect(await p.locator("dialog#dn-skel").getByRole("heading").textContent()).toBe(`titled-${lang}`);
        await p.context().close();
      });

    it("two redraws in one frame keep the saved word", async () => {
      if (skip()) return;
      const { p } = await openPage(browsers[engine]!);
      const line = p.locator('dialog[open] form[data-entry="nm"] > [role="status"]');
      await line.evaluate(async (st) => {
        const el = st as unknown as { dataset: Record<string, string>; dispatchEvent(e: unknown): void };
        el.dataset.dnSaid = "saved";
        for (let i = 0; i < 2; i++) el.dispatchEvent(new CustomEvent("dn:pane", { bubbles: true }));
        for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
      });
      expect(await line.textContent()).toBe(settingStateText("saved", "en"));
      await p.context().close();
    });

    for (const width of [390, 560])
      it(`at ${width} with a mouse, a form's Save, Cancel and aside are 44px tall`, async () => {
        if (skip()) return;
        const { p } = await openPage(browsers[engine]!, "en", { width });
        const heights = await p.locator('dialog[open] form[data-entry="rl"] button').evaluateAll((all) =>
          all.map((b) => Math.round((b as unknown as { getBoundingClientRect(): { height: number } }).getBoundingClientRect().height)),
        );
        expect(heights).toHaveLength(3);
        expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
        await p.context().close();
      });

    it("settingsContract checks only the panes it is given, and names one that is missing", async () => {
      if (skip()) return;
      const { p } = await openPage(browsers[engine]!);
      const r = await settingsContract(p, {
        widths: [1280],
        panes: ["agents", "gone"],
        open: async (pg: Page) => {
          await pg.goto(`${ORIGIN}/home?settings=general`);
          await pg.locator('dialog[open] [data-entry="key"]').waitFor();
        },
      });
      expect(r.visited).toEqual(["agents"]);
      expect(r.problems.filter((x: string) => x.includes('"gone"'))).toHaveLength(1);
      await p.context().close();
    }, 120_000);
  });
