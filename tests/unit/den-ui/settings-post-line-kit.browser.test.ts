import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page, Route } from "playwright";
import { settingsContract } from "../../../packages/den-ui/src/settings-contract.js";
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
const HELP: Record<string, string> = { en: "What people see. Change it any time.", es: "Lo que ve la gente. Cámbialo cuando quieras.", ja: "みんなに見える名前です。いつでも変えられます。" };
const spec = (status: number, lang = "en") =>
  ({
    kind: "settings",
    lang,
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
          { kind: "text", id: "pn", label: "Short name", help: HELP[lang] ?? HELP.en, value: "web", maxLength: 20, form: { action: `/post/${status}/pn` } },
          { kind: "toggle", id: "keys", label: "Keyboard shortcuts", checked: true, form: { action: `/post/${status}/keys` } },
          { kind: "toggle", id: "sounds", label: "Sounds", instant: true, checked: false },
          { kind: "text", id: "tok", label: "Install token", value: "abc", readOnly: true, multiline: true },
          { kind: "text", id: "key", label: "App key", value: "k-123", readOnly: true, copy: true },
          { kind: "action", id: "hub", label: "Den Hub", buttons: [{ label: "Link", action: "link" }] },
          { kind: "form", id: "so", action: `/post/${status}/so`, submit: "Sign out everywhere", rows: [] },
          { kind: "form", id: "nm", label: "Name", action: `/post/${status}/nm`, submit: "Save name", rows: [{ kind: "text", id: "pname", label: "Project name", value: "default", maxLength: 60 }] },
          { kind: "form", id: "lim", label: "Docs per page", action: `/post/${status}/lim`, submit: "Save", rows: [{ kind: "text", type: "number", id: "per", label: "Per page", value: "500" }] },
          { kind: "form", id: "mdl", label: "Model", action: `/post/${status}/mdl`, submit: "Save", rows: [{ kind: "picker", style: "select", id: "model", label: "Model", value: "a", options: [{ value: "a", label: "Small" }, { value: "b", label: "Large" }] }] },
          { kind: "form", id: "rl", label: "Roles", action: `/post/${status}/rl`, submit: "Save", cancel: {}, aside: { label: "Back to the defaults", danger: false }, rows: [{ kind: "text", id: "rn", label: "Role", value: "" }] },
          { kind: "form", id: "two", label: "Both", action: `/post/${status}/two`, submit: "Save both", rows: [{ kind: "text", id: "fa", label: "First", value: "" }, { kind: "text", id: "fb", label: "Second", value: "" }] },
          { kind: "multipicker", id: "who", label: "Who may approve", value: [], groups: [{ label: "Agents", items: [{ value: "a", label: "App Kit" }] }] },
        ],
      },
      { id: "about", title: "About", rows: [{ kind: "note", id: "ver", html: "<p>Version 1</p>" }] },
    ],
  }) as unknown as Spec;

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${["tokens", "base", "dialog", "button", "dialog-nav", "settings-shell", "switch", "setting-row"].map((c) => `<link rel="stylesheet" href="/${c}.css">`).join("")}
<style id="squash"></style></head><body>
<script type="module">
import { mountSettingsShell, settingsShellProblems, SHELL_KINDS } from "/settings-shell.js";
window.problems = () => settingsShellProblems(document.getElementById("dn-settings"), SHELL_KINDS).bad;
const status = Number(new URL(location.href).searchParams.get("status") || 200);
window.shell = mountSettingsShell({ kind: "settings", src: async () => (await fetch("/spec/" + status)).json(), onChange: async () => { throw new Error("Not saved."); } });
const SQUASH = { "1": ".dn-k-retry { min-height: 0 !important; }", narrow: ".dn-k-f input, .dn-k-f select { max-width: 430px !important; }", below: ".dn-k-inrow { flex-direction: column !important; }" };
const sq = new URL(location.href).searchParams.get("squash");
if (sq) document.getElementById("squash").textContent = SQUASH[sq] ?? "";
if (sq === "noreport") new MutationObserver(() => document.querySelectorAll("[data-dk-start] > *").forEach((n) => n.remove())).observe(document.body, { childList: true, subtree: true });
window.shell.open("prefs");
</script></body></html>`;

async function openPage(browser: Browser, status: number, width = 1280, lang = "en"): Promise<{ p: Page; posts: string[] }> {
  const ctx = await browser.newContext({ viewport: { width, height: 860 }, reducedMotion: "reduce" });
  const p = await ctx.newPage();
  await p.addInitScript(() => {
    const w = window as unknown as { copied: string[] };
    w.copied = [];
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t: string) => void w.copied.push(t) }, configurable: true });
  });
  const posts: string[] = [];
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const u = new URL(r.request().url());
    if (u.pathname.startsWith("/spec/")) return r.fulfill({ contentType: "application/json", body: JSON.stringify(spec(Number(u.pathname.slice(6)), lang)) });
    if (u.pathname.startsWith("/post/")) {
      posts.push(`${u.pathname} ${r.request().postData() ?? ""}`);
      const code = Number(/^\/post\/(\d+)\//.exec(u.pathname)?.[1]);
      return r.fulfill({ status: code, contentType: "text/html", body: code < 400 ? settingsShellHtml(spec(code, lang)) : "" });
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

    for (const [lang, retrying, saved] of [
      ["en", "Not saved. Retrying…", "Saved"],
      ["es", "No se guardó. Reintentando…", "Guardado"],
      ["ja", "保存できていません。再試行しています…", "保存しました"],
    ])
      it(`${lang}: a lost connection keeps the page and the typed text, says "${retrying}", retries, then says "${saved}"`, async () => {
        if (skip()) return;
        const { p, posts } = await openPage(browsers[engine]!, 200, 1280, lang);
        await p.evaluate(() => ((window as unknown as { stay: number }).stay = 1));
        let down = 2;
        await p.route(`${ORIGIN}/post/**`, (r: Route) => (down-- > 0 ? r.abort("internetdisconnected") : r.fallback()));
        const name = p.locator('form[data-entry="nm"] input');
        await name.fill("renamed");
        await p.locator('form[data-entry="nm"]').getByRole("button", { name: "Save name" }).click();
        const line = (text: string) => p.locator('form[data-entry="nm"] > [role="status"][aria-live="polite"]', { hasText: new RegExp(`^${text}$`) }).waitFor({ timeout: 10_000 });
        await line(retrying);
        expect(await name.inputValue()).toBe("renamed");
        expect(await p.locator('form[data-entry="nm"] [data-dn-save]').count()).toBe(0);
        await line(saved);
        expect(await p.evaluate(() => (window as unknown as { stay?: number }).stay)).toBe(1);
        expect(down).toBeLessThan(0);
        expect(posts).toHaveLength(1);
        expect(posts[0]).toContain("renamed");
        await p.context().close();
      }, 30_000);

    it("a picker posts on change and says Saved on the redrawn row", async () => {
      if (skip()) return;
      const { p, posts } = await openPage(browsers[engine]!, 200);
      await p.getByRole("radio", { name: "Add to a review" }).click();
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

    it("at 390, Try again after a failed switch save is 44px tall", async () => {
      if (skip()) return;
      const { p } = await openPage(browsers[engine]!, 200, 390);
      await p.getByRole("switch", { name: "Sounds" }).click();
      const again = p.locator('[data-entry="sounds"] [role="alert"]').getByRole("button", { name: "Try again" });
      await again.waitFor({ timeout: 5_000 });
      expect(Math.round((await again.boundingBox())!.height)).toBeGreaterThanOrEqual(44);
      await p.context().close();
    });

    it("the contract measures Try again at 390, and fails a product rule that shrinks it", async () => {
      if (skip()) return;
      const { p } = await openPage(browsers[engine]!, 200, 390);
      const run = async (squash: boolean) =>
        (
          await settingsContract(p, {
            widths: [390],
            open: async (pg: Page) => {
              await pg.goto(`${ORIGIN}/home?settings=prefs${squash ? "&squash=1" : ""}`);
              await pg.locator('dialog[open] [data-entry="cm"] form').waitFor();
            },
          })
        ).problems.filter((x: string) => squash ? x.includes("Try again") : true);
      await expect(run(false)).resolves.toEqual([]);
      const bad = await run(true);
      expect(bad).toHaveLength(1);
      await p.context().close();
    }, 120_000);

    const fit = async (p: Page, width: number, squash: string) =>
      (
        await settingsContract(p, {
          widths: [width],
          open: async (pg: Page) => {
            await pg.goto(`${ORIGIN}/home?settings=prefs${squash ? `&squash=${squash}` : ""}`);
            await pg.locator('dialog[open] [data-entry="cm"] form').waitFor();
          },
        })
      ).problems;

    it("the contract passes at 1280 with every field filling its row and each one-field form on one row", async () => {
      if (skip()) return;
      const { p } = await openPage(browsers[engine]!, 200, 1280);
      await expect(fit(p, 1280, "")).resolves.toEqual([]);
      await p.context().close();
    }, 120_000);

    it("the contract checks only the panes it is given, and names one that is not in the side list", async () => {
      if (skip()) return;
      const { p } = await openPage(browsers[engine]!, 200, 1280);
      const r = await settingsContract(p, {
        widths: [1280],
        panes: ["about", "gone"],
        open: async (pg: Page) => {
          await pg.goto(`${ORIGIN}/home?settings=prefs`);
          await pg.locator('dialog[open] [data-entry="cm"] form').waitFor();
        },
      });
      expect(r.visited).toEqual(["about"]);
      expect(r.problems.filter((x: string) => x.includes('"gone"'))).toHaveLength(1);
      await p.context().close();
    }, 120_000);

    it("the contract never waits on a Settings pop-up that Esc took off the page, even with no default timeout", async () => {
      if (skip()) return;
      const { p } = await openPage(browsers[engine]!, 200, 1280);
      p.setDefaultTimeout(0);
      const t0 = Date.now();
      const r = await settingsContract(p, {
        widths: [1280],
        panes: ["about"],
        open: async (pg: Page) => {
          await pg.goto(`${ORIGIN}/home?settings=prefs`);
          await pg.locator('dialog[open] [data-entry="cm"] form').waitFor({ timeout: 10_000 });
        },
      });
      expect(r.problems.filter((x: string) => /Esc/.test(x))).toEqual([]);
      expect(Date.now() - t0).toBeLessThan(20_000);
      await p.context().close();
    }, 40_000);

    it("the contract fails a field held narrower than its row", async () => {
      if (skip()) return;
      const { p } = await openPage(browsers[engine]!, 200, 1280);
      const bad = (await fit(p, 1280, "narrow")).filter((x: string) => /field "Per page"/.test(x));
      expect(bad).toHaveLength(1);
      await p.context().close();
    }, 120_000);

    it("the contract fails a one-field form whose button sits below its field", async () => {
      if (skip()) return;
      const { p } = await openPage(browsers[engine]!, 200, 1280);
      const bad = (await fit(p, 1280, "below")).filter((x: string) => /"lim"/.test(x));
      expect(bad).toHaveLength(1);
      await p.context().close();
    }, 120_000);

    it("the contract fails a pop-up whose footer has no Report", async () => {
      if (skip()) return;
      const { p } = await openPage(browsers[engine]!, 200, 1280);
      const bad = (await fit(p, 1280, "noreport")).filter((x: string) => /no Report/.test(x));
      expect(bad).toHaveLength(1);
      await p.context().close();
    }, 120_000);

    it("with no Report passed in, the footer draws the kit's own, and it opens Report an issue", async () => {
      if (skip()) return;
      const { p } = await openPage(browsers[engine]!, 200, 1280);
      await p.locator("dialog[open]").getByRole("button", { name: "Report an issue" }).click();
      await p.getByRole("heading", { name: "Report an issue" }).waitFor({ timeout: 5_000 });
      await p.context().close();
    });

    for (const lang of ["en", "es", "ja"])
      it(`${lang}: a text field's description reads its help note, then its counter, and no id is used twice`, async () => {
        if (skip()) return;
        const { p } = await openPage(browsers[engine]!, 200, 1280, lang);
        const got = await p.evaluate(() => {
          const box = document.querySelector('dialog[open] [data-entry="pn"] input[id$="-i"]')!;
          const ids = (box.getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean);
          const all = [...document.querySelectorAll("[id]")].map((e) => e.id);
          return {
            parts: ids.map((id) => document.getElementById(id)?.textContent?.trim() ?? null),
            twice: all.filter((id, i) => all.indexOf(id) !== i),
          };
        });
        expect(got.parts[0]).toBe(HELP[lang]);
        expect(got.parts).toHaveLength(2);
        expect(got.parts[1]).toMatch(/3.*20/);
        expect(got.twice).toEqual([]);
        await p.context().close();
      });

    for (const [lang, copied] of [
      ["en", "Copied"],
      ["es", "Copiado"],
      ["ja", "コピーしました"],
    ])
      it(`${lang}: Copy says "${copied}" in a polite status line, not only on its button`, async () => {
        if (skip()) return;
        const { p } = await openPage(browsers[engine]!, 200, 1280, lang);
        const row = p.locator('[data-entry="key"]');
        await row.locator("button[data-den-copy]").click();
        const line = row.locator('[role="status"][aria-live="polite"]:not(button)', { hasText: new RegExp(`^${copied}$`) });
        await line.waitFor({ state: "attached", timeout: 2_000 });
        expect(await line.count()).toBe(1);
        await p.context().close();
      });

    it("Copy on a read-only row copies its value, says Copied, and is 44px at 390", async () => {
      if (skip()) return;
      const { p } = await openPage(browsers[engine]!, 200, 390);
      const row = p.locator('[data-entry="key"]');
      const copy = row.getByRole("button", { name: "Copy" });
      expect(Math.round((await copy.boundingBox())!.height)).toBeGreaterThanOrEqual(44);
      await copy.click();
      await row.getByRole("button", { name: "Copied" }).waitFor({ timeout: 2_000 });
      await expect(p.evaluate(() => (window as unknown as { copied: string[] }).copied)).resolves.toEqual(["k-123"]);
      await row.getByRole("button", { name: "Copy" }).waitFor({ timeout: 5_000 });
      await p.context().close();
    });

    it("at 1280, action, form and text-row buttons are at least 32px tall", async () => {
      if (skip()) return;
      const { p } = await openPage(browsers[engine]!, 200, 1280);
      await p.addStyleTag({ content: "body { font-size: 13px; line-height: 1.2; }" });
      for (const [row, name] of [["hub", "Link"], ["so", "Sign out everywhere"], ["tz", "Save"]]) {
        const b = p.locator(`[data-entry="${row}"]`).getByRole("button", { name });
        expect(Math.round((await b.boundingBox())!.height)).toBeGreaterThanOrEqual(32);
      }
      await p.context().close();
    });

    for (const [width, min] of [[390, 44], [1280, 32]] as const)
      it(`at ${width}, the multipicker's + Add is at least ${min}px tall`, async () => {
        if (skip()) return;
        const { p } = await openPage(browsers[engine]!, 200, width);
        await p.addStyleTag({ content: "body { font-size: 13px; line-height: 1.2; }" });
        const add = p.locator('[data-entry="who"]').getByRole("button", { name: /Add/ });
        expect(Math.round((await add.boundingBox())!.height)).toBeGreaterThanOrEqual(min);
        await p.context().close();
      });

    for (const width of [390, 560])
      it(`at ${width} with a mouse, a form's Save, Cancel and aside are 44px tall`, async () => {
        if (skip()) return;
        const { p } = await openPage(browsers[engine]!, 200, width);
        const row = p.locator('[data-entry="rl"]');
        const got: Record<string, number> = {};
        for (const name of ["Save", "Cancel", "Back to the defaults"])
          got[name] = Math.round((await row.getByRole("button", { name, exact: true }).boundingBox())!.height);
        expect(got).toEqual({ Save: expect.any(Number), Cancel: expect.any(Number), "Back to the defaults": expect.any(Number) });
        expect(Math.min(...Object.values(got))).toBeGreaterThanOrEqual(44);
        await p.context().close();
      });

    it("at 1280, a form row with no Cancel puts its submit at the form's right edge", async () => {
      if (skip()) return;
      const { p } = await openPage(browsers[engine]!, 200, 1280);
      const got = await p.locator('[data-entry="so"]').evaluate((row) => {
        const f = row.closest("form") ?? row.querySelector("form")!;
        const b = [...f.querySelectorAll("button")].find((x) => x.textContent!.trim() === "Sign out everywhere")!;
        const fr = f.getBoundingClientRect();
        return Math.round(fr.right - parseFloat(getComputedStyle(f).paddingRight) - b.getBoundingClientRect().right);
      });
      expect(Math.abs(got)).toBeLessThanOrEqual(1);
      await p.context().close();
    });

    for (const width of [1280, 390])
      it(`at ${width}, a one-field form's buttons sit ${width > 480 ? "level with the field, at the end" : "under the field, full width"}; a two-field form's stay under its fields`, async () => {
        if (skip()) return;
        const { p } = await openPage(browsers[engine]!, 200, width);
        const box = async (row: string, role: "textbox" | "button", name: string) => (await p.locator(`[data-entry="${row}"]`).getByRole(role, { name }).boundingBox())!;
        const input = await box("nm", "textbox", "Project name");
        const save = await box("nm", "button", "Save name");
        const form = (await p.locator('[data-entry="nm"]').boundingBox())!;
        if (width > 480) {
          expect(Math.abs(input.y + input.height / 2 - (save.y + save.height / 2))).toBeLessThan(3);
          expect(save.x).toBeGreaterThan(input.x + input.width);
          expect(Math.abs(form.x + form.width - (save.x + save.width))).toBeLessThan(3);
        } else {
          expect(save.y).toBeGreaterThanOrEqual(input.y + input.height);
          expect(Math.abs(save.width - input.width)).toBeLessThan(2);
        }
        const second = await box("two", "textbox", "Second");
        const both = await box("two", "button", "Save both");
        expect(both.y).toBeGreaterThanOrEqual(second.y + second.height);
        await p.context().close();
      });

    it("the contract fails a read-only row that shows a Save", async () => {
      if (skip()) return;
      const { p } = await openPage(browsers[engine]!, 200);
      await p.evaluate(() => document.querySelector('[data-entry="tok"]')!.insertAdjacentHTML("beforeend", '<button type="button" disabled>Save</button>'));
      await expect(p.evaluate(() => (window as unknown as { problems: () => string[] }).problems())).resolves.toEqual([
        'pane "prefs": read-only row "tok" shows a Save',
      ]);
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
