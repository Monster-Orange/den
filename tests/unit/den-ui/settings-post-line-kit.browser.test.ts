import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page, Route } from "playwright";
import { settingsShellHtml } from "../../../packages/den-ui/src/settings-shell.js";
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

type Spec = Parameters<typeof settingsShellHtml>[0];
const spec = (status: number) =>
  ({
    kind: "settings",
    title: "Settings",
    base: "/",
    closeHref: "/",
    current: "prefs",
    panes: [
      {
        id: "prefs",
        title: "Preferences",
        rows: [
          {
            kind: "picker",
            id: "cm",
            label: "Commenting",
            value: "now",
            form: { action: `/post/${status}/cm` },
            options: [
              { value: "now", label: "Send each comment now" },
              { value: "review", label: "Add to a review" },
            ],
          },
          { kind: "text", id: "tz", label: "Time zone", value: "UTC", form: { action: `/post/${status}/tz` } },
          { kind: "toggle", id: "keys", label: "Keyboard shortcuts", checked: true, form: { action: `/post/${status}/keys` } },
        ],
      },
    ],
  }) as unknown as Spec;

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${["tokens", "base", "dialog", "button", "dialog-nav", "settings-shell", "switch", "setting-row"].map((c) => `<link rel="stylesheet" href="/${c}.css">`).join("")}
</head><body>
<script type="module">
import { mountSettingsShell, settingsShellProblems, SHELL_KINDS } from "/settings-shell.js";
window.problems = () => settingsShellProblems(document.getElementById("dn-settings"), SHELL_KINDS).bad;
const status = Number(new URL(location.href).searchParams.get("status") || 200);
window.shell = mountSettingsShell({ kind: "settings", src: async () => (await fetch("/spec/" + status)).json() });
window.shell.open("prefs");
</script></body></html>`;

async function openPage(browser: Browser, status: number): Promise<{ p: Page; posts: string[] }> {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, reducedMotion: "reduce" });
  const p = await ctx.newPage();
  const posts: string[] = [];
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const u = new URL(r.request().url());
    if (u.pathname.startsWith("/spec/")) return r.fulfill({ contentType: "application/json", body: JSON.stringify(spec(Number(u.pathname.slice(6)))) });
    if (u.pathname.startsWith("/post/")) {
      posts.push(`${u.pathname} ${r.request().postData() ?? ""}`);
      const code = Number(/^\/post\/(\d+)\//.exec(u.pathname)?.[1]);
      return r.fulfill({ status: code, contentType: "text/html", body: code < 400 ? settingsShellHtml(spec(code)) : "" });
    }
    const f = u.pathname.slice(1);
    if (/^[a-z-]+\.(js|css)$/.test(f) && fs.existsSync(path.join(SRC, f)))
      return r.fulfill({ contentType: f.endsWith(".css") ? "text/css" : "text/javascript", body: fs.readFileSync(path.join(SRC, f), "utf-8") });
    return r.fulfill({ contentType: "text/html", body: PAGE });
  });
  await p.goto(`${ORIGIN}/home?settings=prefs&status=${status}`);
  await p.locator('dialog[open] [data-entry="cm"] form').waitFor();
  return { p, posts };
}

const said = (p: Page, id: string, text: string) =>
  p.locator(`[data-entry="${id}"] form > [role="status"][aria-live="polite"]`, { hasText: new RegExp(`^${text}$`) }).waitFor({ timeout: 5_000 });

for (const engine of ["chromium", "webkit"])
  describe(`den-ui settings: a row that posts its own form (${engine})`, () => {
    const skip = () => !browsers[engine];

    it("a picker posts on change and says Saved on the redrawn row", async () => {
      if (skip()) return;
      const { p, posts } = await openPage(browsers[engine]!, 200);
      await p.getByRole("radio", { name: "Add to a review" }).check();
      await said(p, "cm", "Saved");
      expect(posts).toHaveLength(1);
      expect(posts[0]).toContain("/post/200/cm");
      await p.context().close();
    });

    it("a text row's Save says Saved", async () => {
      if (skip()) return;
      const { p } = await openPage(browsers[engine]!, 200);
      await p.getByRole("textbox", { name: "Time zone" }).fill("Europe/Paris");
      await p.locator('[data-entry="tz"]').getByRole("button", { name: "Save" }).click();
      await said(p, "tz", "Saved");
      await p.context().close();
    });

    it("a toggle's Save says Saved in its own state line", async () => {
      if (skip()) return;
      const { p, posts } = await openPage(browsers[engine]!, 200);
      await p.getByRole("switch", { name: "Keyboard shortcuts" }).uncheck();
      await p.locator('[data-entry="keys"]').getByRole("button", { name: "Save" }).click();
      await p.locator('[data-entry="keys"] form [role="status"]', { hasText: /^Saved$/ }).waitFor({ timeout: 5_000 });
      expect(posts[0]).toContain("/post/200/keys");
      await p.context().close();
    });

    it("a failed post says Not saved with Try again", async () => {
      if (skip()) return;
      const { p, posts } = await openPage(browsers[engine]!, 500);
      await p.getByRole("radio", { name: "Add to a review" }).check();
      const err = p.locator('[data-entry="cm"] [role="alert"]');
      await err.filter({ hasText: "Not saved." }).waitFor({ timeout: 5_000 });
      const again = p.waitForRequest((q) => q.url().includes("/post/500/cm"));
      await err.getByRole("button", { name: "Try again" }).click();
      await again;
      expect(posts).toHaveLength(2);
      await p.context().close();
    });

    it("the contract passes with the line, and fails a posting row without one", async () => {
      if (skip()) return;
      const { p } = await openPage(browsers[engine]!, 200);
      await expect(p.evaluate(() => (window as unknown as { problems: () => string[] }).problems())).resolves.toEqual([]);
      await p.evaluate(() => document.querySelector('[data-entry="cm"] form > [role="status"]')!.remove());
      await expect(p.evaluate(() => (window as unknown as { problems: () => string[] }).problems())).resolves.toEqual([
        'pane "prefs": posting row "cm" has no kit save line',
      ]);
      await p.context().close();
    });
  });
