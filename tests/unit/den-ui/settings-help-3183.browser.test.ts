import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page, Route } from "playwright";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const SRC = path.join(__dirname, "../../../packages/den-ui/src");
const ORIGIN = "http://kit.test";
let browser: Browser | null = null;

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    browser = await launchBrowser(pw.chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser] });
}, 60_000);

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${["tokens", "base", "dialog", "button", "dialog-nav", "settings-shell", "switch", "setting-row"].map((c) => `<link rel="stylesheet" href="/${c}.css">`).join("")}
</head><body>
<script type="module">
import { mountSettingsShell, updateField } from "/settings-shell.js";
const two = [{ value: "a", label: "A" }, { value: "b", label: "B" }];
const form = { action: "/f" };
const spec = {
  kind: "settings", title: "Settings", base: "/", closeHref: "/", current: "p",
  panes: [{ id: "p", title: "Pane", rows: [
    { kind: "text", id: "text", label: "Text", help: "h", value: "x", maxLength: 20, form },
    { kind: "text", id: "number", label: "Number", help: "h", type: "number", value: 4, form },
    { kind: "text", id: "area", label: "Area", help: "h", multiline: true, value: "x", form },
    { kind: "picker", id: "select", label: "Select", help: "h", style: "select", value: "a", options: two, form },
    { kind: "picker", id: "seg", label: "Segments", help: "h", style: "seg", value: "a", options: [1, 2, 3, 4, 5].map((n) => ({ value: "v" + n, label: "Choice " + n })), form },
    { kind: "text", id: "bare", label: "Bare", value: "x", maxLength: 20, form },
    { kind: "picker", id: "barepick", label: "Bare select", style: "select", value: "a", options: two, form },
  ] }],
};
window.updateField = (id, patch) => updateField(document.body, id, patch);
mountSettingsShell({ kind: "settings", src: async () => spec, onChange: async () => ({}), onSubmit: async () => ({}) }).open("p");
window.ready = true;
</script></body></html>`;

async function openPage(width = 1280): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width, height: 900 },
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
  await p.goto(`${ORIGIN}/`);
  await p.waitForSelector('[data-entry="barepick"] select');
  return p;
}

const skip = () => !browser && process.env.DEN_SKIP_BROWSER_TESTS === "1";

const described = (p: Page, row: string, control = "input, textarea, select") =>
  p.evaluate(
    ([id, sel]) =>
      document
        .querySelector(`[data-entry="${id}"]`)!
        .querySelector(sel)!
        .getAttribute("aria-describedby"),
    [row, control],
  );

const update = (p: Page, id: string, patch: Record<string, unknown>) =>
  p.evaluate(
    ([i, x]) =>
      (
        window as unknown as { updateField(i: string, x: unknown): void }
      ).updateField(i as string, x),
    [id, patch] as const,
  );

const SEG = ".dn-k-opts";

describe("issue 3183: a field's help note is in its description", () => {
  it("text, number, textarea and select name the help first, then the counter", async () => {
    if (skip()) return;
    const p = await openPage();
    try {
      expect(await described(p, "text")).toBe("text-h text-n");
      expect(await described(p, "number")).toBe("number-h");
      expect(await described(p, "area")).toBe("area-h");
      expect(await described(p, "select")).toBe("select-h");
      expect(await described(p, "seg", SEG)).toBe("seg-h");
      for (const id of ["text", "number", "area", "select", "seg"])
        expect(
          await p.locator(`[data-entry="${id}"] [id="${id}-h"]`).count(),
        ).toBe(1);
    } finally {
      await p.context().close();
    }
  });

  it("a row with no help names none, and no id is used twice", async () => {
    if (skip()) return;
    const p = await openPage();
    try {
      expect(await described(p, "bare")).toBe("bare-n");
      expect(await described(p, "barepick")).toBeNull();
      const twice = await p.evaluate(() => {
        const ids = [...document.querySelectorAll("[id]")].map((e) => e.id);
        return ids.filter((id, i) => ids.indexOf(id) !== i);
      });
      expect(twice).toEqual([]);
    } finally {
      await p.context().close();
    }
  });

  it("an error shown in the page follows the help, and clearing it keeps the help", async () => {
    if (skip()) return;
    const p = await openPage();
    try {
      await update(p, "text", { error: "no" });
      expect(await described(p, "text")).toBe("text-h text-err text-n");
      await update(p, "text", { error: "" });
      expect(await described(p, "text")).toBe("text-h text-n");
      await update(p, "bare", { error: "no" });
      expect(await described(p, "bare")).toBe("bare-err bare-n");
      await update(p, "seg", { error: "no" });
      expect(await described(p, "seg", SEG)).toBe("seg-h seg-err");
    } finally {
      await p.context().close();
    }
  });

  it("new options for a select keep its help and its error", async () => {
    if (skip()) return;
    const p = await openPage();
    try {
      await update(p, "select", { error: "no" });
      await update(p, "select", { options: [{ value: "c", label: "C" }] });
      expect(await described(p, "select")).toBe("select-h select-err");
      expect(
        await p.getAttribute('[data-entry="select"] select', "aria-invalid"),
      ).toBe("true");
    } finally {
      await p.context().close();
    }
  });

  it("at phone width, the select the segments fold into has the same description", async () => {
    if (skip()) return;
    const p = await openPage(390);
    try {
      const folded = '[data-entry="seg"] select.dn-k-seg-sel';
      await p.waitForSelector(folded);
      expect(await p.getAttribute(folded, "aria-describedby")).toBe("seg-h");
      await update(p, "seg", { error: "no" });
      expect(await p.getAttribute(folded, "aria-describedby")).toBe(
        "seg-h seg-err",
      );
      await update(p, "seg", { error: "" });
      expect(await p.getAttribute(folded, "aria-describedby")).toBe("seg-h");
    } finally {
      await p.context().close();
    }
  });
});
