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
<html lang="xx"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${["tokens", "base", "dialog", "button", "dialog-nav", "settings-shell", "switch", "setting-row"].map((c) => `<link rel="stylesheet" href="/${c}.css">`).join("")}
</head><body>
<script type="module">
import { configureDialog } from "/dialog.js";
import { mountSettingsShell } from "/settings-shell.js";
configureDialog({
  lang: () => "xx",
  words: { xx: { ok: "XX-ok", cancel: "XX-cancel", close: "XX-close", report: "XX-report-issue" } },
  report: () => '<button type="button" class="den-btn" data-host-report>XX-report</button>',
});
const spec = {
  kind: "settings", title: "XX-title", base: "/", closeHref: "/", current: "keep", lang: "xx",
  panes: [{ id: "keep", title: "XX-keep", rows: [{ kind: "text", id: "a", label: "XX-a", value: "" }] }],
};
window.shell = mountSettingsShell({ kind: "settings", src: async () => spec });
window.shell.open("keep");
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
  await p.getByRole("button", { name: "XX-report-issue" }).waitFor({ timeout: 10_000 }).catch(() => undefined);
  return p;
}

const labels = (p: Page) =>
  p.evaluate(() =>
    [...document.querySelectorAll("button, a")].map((b) => (b.getAttribute("aria-label") || b.textContent || "").trim()),
  );

for (const engine of ["chromium", "webkit"])
  describe(`den-ui settings: the host's dialog words (${engine})`, () => {
    const skip = () => !browsers[engine];

    it("Close and Report come from the host's words; Report is the frame's own button, not the host's", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!);
      const seen = await labels(p);
      expect(seen).toContain("XX-close");
      expect(seen).toContain("XX-report-issue");
      expect(seen).not.toContain("XX-report");
      expect(seen.filter((s) => s === "Close" || s === "Report an issue")).toEqual([]);
      await p.context().close();
    });
  });
