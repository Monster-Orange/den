import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type ChildProcess } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { startDenServer } from "../../child-servers.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";
import { enText } from "./helpers/en-catalog.js";

const ENGINE = path.resolve(__dirname, "../../..");
let tmp = "";
let port = 0;
let server: ChildProcess;
let browser: Browser | null = null;

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-cl-")));
  const root = path.join(tmp, "dist");
  fs.mkdirSync(path.join(root, "config", "local"), { recursive: true });
  fs.writeFileSync(path.join(root, "den.yml"), "product:\n  name: den\n");
  fs.writeFileSync(
    path.join(root, "config", "den.yml"),
    "environments: [local]\n",
  );
  const started = await startDenServer(
    path.join(ENGINE, "node_modules", ".bin", "tsx"),
    [path.join(ENGINE, "src", "ui", "server", "index.ts")],
    {
      cwd: root,
      env: {
        ...process.env,
        DEN_ROOT: root,
        DEN_ENGINE_ROOT: ENGINE,
        DEN_HOME: path.join(tmp, "home"),
        HOME: path.join(tmp, "home"),
        DEN_NO_OPEN: "1",
      },
    },
  );
  server = started.server;
  port = started.port;
}, 40_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [server],
    after: () => {
      if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
    },
  });
});

const state = (p: Page) =>
  p.evaluate(() => {
    const overlay = document.getElementById("cl-overlay");
    const box = overlay;
    const body = document.getElementById("cl-body");
    const a = document.activeElement;
    return {
      open: !!overlay?.classList.contains("open"),
      scrollTop: body ? Math.round(body.scrollTop) : -1,
      focusInside: !!box && box.contains(a),
      focus: a?.id || a?.tagName || "",
      expanded:
        document.getElementById("cl-more")?.getAttribute("aria-expanded") ===
        "true",
    };
  });

async function openFromPill(p: Page): Promise<void> {
  await p.focus("#version-pill");
  await p.keyboard.press("Enter");
  await p.waitForSelector("#cl-overlay.open");
}

async function scrollBody(p: Page): Promise<number> {
  return p.evaluate(() => {
    const body = document.getElementById("cl-body")!;
    body.scrollTop = 4000;
    return body.scrollTop;
  });
}

function addRepo(): void {
  fs.writeFileSync(
    path.join(tmp, "dist", "config", "local", "workspaces.yml"),
    "active: [default]\nfocus: default\nworkspaces:\n  default:\n    services:\n      shop:\n        mode: dev-managed\n        path: /nowhere/shop\n",
  );
}

describe("the What's new dialog", () => {
  it("never opens by itself on a brand-new Den: that version counts as seen", async () => {
    if (!browser) return;
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    await signIn(ctx, path.join(tmp, "home"), `http://127.0.0.1:${port}`);
    const p = await ctx.newPage();
    await p.goto(`http://127.0.0.1:${port}/services`);
    await p.waitForFunction(
      () => !!localStorage.getItem("den-changelog-seen"),
      null,
      { timeout: 10_000 },
    );
    expect((await state(p)).open).toBe(false);
    await ctx.close();
    addRepo();
  }, 40_000);

  it("is a labelled modal that takes focus, keeps Tab in, and gives it back", async () => {
    if (!browser) return;
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    await signIn(ctx, path.join(tmp, "home"), `http://127.0.0.1:${port}`);
    const p = await ctx.newPage();
    await p.goto(`http://127.0.0.1:${port}/services`);
    await p.waitForSelector("#cl-overlay.open", { timeout: 10_000 });
    const box = p.locator("#cl-overlay");
    expect(await box.getAttribute("role")).toBe("dialog");
    expect(await box.getAttribute("aria-modal")).toBe("true");
    const labelledBy = await box.getAttribute("aria-labelledby");
    expect(await p.locator(`#${labelledBy}`).textContent()).toBe(enText("cl.title"));
    expect(await state(p)).toEqual(
      expect.objectContaining({ focusInside: true, focus: "cl-title" }),
    );
    await p.keyboard.press("Shift+Tab");
    expect(await state(p)).toEqual(
      expect.objectContaining({ focusInside: true, focus: "cl-got-it-btn" }),
    );
    for (let i = 0; i < 6; i++) {
      await p.keyboard.press(i % 2 ? "Shift+Tab" : "Tab");
      await p.keyboard.press("Tab");
      expect((await state(p)).focusInside).toBe(true);
    }
    await p.keyboard.press("Escape");
    expect(await state(p)).toEqual(
      expect.objectContaining({ open: false, focus: "version-pill" }),
    );
    await openFromPill(p);
    await p.click("#cl-close-btn");
    expect((await state(p)).focus).toBe("version-pill");
    await ctx.close();
  }, 40_000);

  it.each([
    ["Escape", false],
    ["Escape", true],
    ["close", false],
    ["close", true],
    ["got it", false],
    ["got it", true],
  ])(
    "reopens at the top after %s (expanded: %s)",
    async (how, expand) => {
      if (!browser) return;
      const ctx = await browser.newContext({
        viewport: { width: 1024, height: 300 },
      });
      await signIn(ctx, path.join(tmp, "home"), `http://127.0.0.1:${port}`);
      const p = await ctx.newPage();
      await p.route("**/api/changelog", async (route) => {
        const res = await route.fetch();
        const list = (await res.json()) as {
          sections: Record<string, { text: string; sub: string[] }[]>;
        }[];
        if (list[0]) {
          const fixed = list[0].sections.Fixed ?? [];
          for (let i = 0; i < 12; i++)
            fixed.push({ text: `A fixed thing, number ${i + 1}.`, sub: [] });
          list[0].sections.Fixed = fixed;
        }
        await route.fulfill({ response: res, json: list });
      });
      await p.goto(`http://127.0.0.1:${port}/services`);
      await p.waitForSelector("#cl-overlay.open", { timeout: 10_000 });
      if (expand) {
        await p.click("#cl-more");
        expect((await state(p)).expanded).toBe(true);
      }
      expect(await scrollBody(p)).toBeGreaterThan(0);
      if (how === "Escape") await p.keyboard.press("Escape");
      else if (how === "close") await p.click("#cl-close-btn");
      else await p.click("#cl-got-it-btn");
      expect((await state(p)).open).toBe(false);
      await openFromPill(p);
      expect(await state(p)).toEqual(
        expect.objectContaining({ open: true, scrollTop: 0, expanded: false }),
      );
      await ctx.unrouteAll({ behavior: "ignoreErrors" });
      await ctx.close();
    },
    30_000,
  );
});
