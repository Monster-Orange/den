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
<script type="module">
import { mountSettingsShell } from "/settings-shell.js";
window.acts = [];
document.addEventListener("dn:action", (e) => window.acts.push(e.detail.action));
const spec = {
  kind: "settings", title: "Settings", base: "/", closeHref: "/", current: "keep",
  panes: [{ id: "keep", title: "Keep", rows: [{
    kind: "form", id: "tok", label: "Sign-in token", action: "",
    rows: [{ kind: "text", id: "tok.v", label: "Token", value: "" }],
    submit: "Save",
    aside: { label: "Clear", action: "tok|clear", danger: true, confirm: { title: "Clear the token?", body: "It stops working.", okLabel: "Clear it", danger: true } },
  }] }],
};
window.shell = mountSettingsShell({ kind: "settings", src: async () => spec });
window.shell.open("keep");
window.ready = true;
</script></body></html>`;

async function openPage(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, reducedMotion: "reduce" });
  const p = await ctx.newPage();
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const f = new URL(r.request().url()).pathname.slice(1);
    if (/^[a-z-]+\.(js|css)$/.test(f) && fs.existsSync(path.join(SRC, f)))
      return r.fulfill({ contentType: f.endsWith(".css") ? "text/css" : "text/javascript", body: fs.readFileSync(path.join(SRC, f), "utf-8") });
    return r.fulfill({ contentType: "text/html", body: PAGE });
  });
  await p.goto(`${ORIGIN}/home`);
  await p.getByRole("button", { name: "Clear" }).waitFor({ timeout: 10_000 });
  return p;
}

for (const engine of ["chromium", "webkit"])
  describe(`den-ui settings: a form's own button that asks first (${engine})`, () => {
    const skip = () => !browsers[engine];

    it("a Clear that is not a submit button still runs its action after OK", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!);
      const errors: string[] = [];
      p.on("pageerror", (e) => errors.push(e.message));
      expect(await p.getByRole("button", { name: "Clear" }).getAttribute("type")).toBe("button");
      await p.getByRole("button", { name: "Clear" }).click();
      await p.getByRole("button", { name: "Clear it" }).click();
      await p.waitForFunction(() => (window as unknown as { acts: string[] }).acts.length > 0, null, { timeout: 3_000 }).catch(() => undefined);
      expect(await p.evaluate(() => (window as unknown as { acts: string[] }).acts)).toEqual(["tok|clear"]);
      expect(errors).toEqual([]);
      await p.context().close();
    });

    const acts = (p: Page) =>
      p.evaluate(() => (window as unknown as { acts: string[] }).acts);
    const askThen = async (change: "replaced" | "removed") => {
      const p = await openPage(browsers[engine]!);
      await p.getByRole("button", { name: "Clear" }).click();
      await p.getByRole("button", { name: "Clear it" }).waitFor();
      await p.evaluate((how) => {
        const b = document.querySelector('[data-dn-action="tok|clear"]')!;
        if (how === "removed") b.remove();
        else b.replaceWith(b.cloneNode(true));
      }, change);
      await p.getByRole("button", { name: "Clear it" }).click();
      await p.getByRole("button", { name: "Clear it" }).waitFor({ state: "detached" });
      return p;
    };

    it("a row redrawn while the question is open still runs the action once", async () => {
      if (skip()) return;
      const p = await askThen("replaced");
      expect(await acts(p)).toEqual(["tok|clear"]);
      await p.context().close();
    });

    it("an action gone from the row by the time of OK runs nothing", async () => {
      if (skip()) return;
      const p = await askThen("removed");
      expect(await acts(p)).toEqual([]);
      await p.context().close();
    });

    it("Cancel in the question runs nothing", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!);
      await p.getByRole("button", { name: "Clear" }).click();
      await p.getByRole("button", { name: "Cancel" }).click();
      expect(await p.evaluate(() => (window as unknown as { acts: string[] }).acts)).toEqual([]);
      await p.context().close();
    });
  });
