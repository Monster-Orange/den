import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import { reportAtOnce, reportMisses, reportSeen } from "./report-at-once.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { pageImport } from "./helpers/page-import.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

jest.setTimeout(60_000);

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [s],
  });
});

const skip = () => !browser;

async function open(route: string, width = 1440): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width, height: 900 },
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  await signInPage(p, s!.stateDir, s!.base, route);
  await p.waitForFunction(() => !!(window as { denShell?: unknown }).denShell);
  return p;
}

async function hideWhatsNew(p: Page): Promise<void> {
  await p.addStyleTag({ content: "#cl-overlay{display:none!important}" });
  await p.evaluate(() =>
    (window as { closeChangelog?: () => void }).closeChangelog?.(),
  );
  await p.waitForFunction(() => !document.querySelector("#cl-overlay[open]"));
}

async function missing(p: Page): Promise<string[]> {
  await p.evaluate(
    () =>
      new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(() => r(null))),
      ),
  );
  await p.waitForTimeout(150);
  return p.evaluate(() => {
    const PROBE =
      'dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"], .den-drawer, .den-pop:not([role="menu"]):not([role="listbox"]), .den-sheet';
    const MAY = ".fb-dlg, .bz-dlg, .den-rail, .den-rail-box, .den-bell-ask";
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(PROBE)) {
      if (el.matches(MAY) || el.closest(MAY)) continue;
      if (
        el.tagName === "DIALOG" &&
        !(el as HTMLDialogElement).open &&
        !el.matches(":popover-open")
      )
        continue;
      if (el.hidden || el.closest("[hidden]")) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (getComputedStyle(el).visibility === "hidden") continue;
      const host = el.parentElement?.closest(PROBE);
      const has = (x: Element) =>
        [...x.querySelectorAll<HTMLElement>("[data-den-report]")].some(
          (b) => b.getBoundingClientRect().width > 0,
        );
      if (has(el) || (host && has(host))) continue;
      out.push(
        `${el.tagName.toLowerCase()}.${[...el.classList].join(".")}${el.id ? "#" + el.id : ""}`,
      );
    }
    return out;
  });
}

async function topBarPlacement(p: Page, wide: boolean): Promise<string[]> {
  return p.evaluate((isWide) => {
    const bad: string[] = [];
    const vis = (e: Element | null) => {
      const r = e?.getBoundingClientRect();
      return !!r && r.width > 0 && r.height > 0;
    };
    const top = [
      ...document.querySelectorAll<HTMLElement>(".den-top [data-den-report]"),
    ];
    if (top.length !== 1) return ["top bar has " + top.length + " Report"];
    const b = top[0]!;
    const bell = document.getElementById("den-bell");
    if (!vis(b)) bad.push("top Report not visible");
    if (b.nextElementSibling !== bell) bad.push("not right before the bell");
    const user = document.getElementById("den-user");
    if (
      user &&
      bell &&
      !(bell.compareDocumentPosition(user) & Node.DOCUMENT_POSITION_FOLLOWING)
    )
      bad.push("account not after the bell");
    if (!/\S/.test(b.querySelector("span")?.textContent ?? ""))
      bad.push("no word");
    if (!b.querySelector("svg")) bad.push("no icon");
    if (!(b.getAttribute("title") ?? "").includes("⌘⇧F"))
      bad.push("tooltip lacks the shortcut");
    if (vis(b.querySelector("kbd")) !== isWide)
      bad.push("kbd " + (isWide ? "hidden when wide" : "shown when narrow"));
    if (
      document.querySelector(
        ".den-rail [data-den-report], .den-rail [data-act=report]",
      )
    )
      bad.push("Report in the rail");
    if (document.documentElement.scrollWidth > innerWidth)
      bad.push("page scrolls sideways");
    return bad;
  }, wide);
}

async function misplaced(p: Page): Promise<string[]> {
  return p.evaluate(() => {
    const out: string[] = [];
    for (const b of document.querySelectorAll<HTMLElement>(
      "[data-den-report]",
    )) {
      if (b.closest(".den-top, .den-rail, .fb-dlg")) continue;
      const r = b.getBoundingClientRect();
      if (!r.width) continue;
      const row = b.parentElement!;
      for (const o of row.querySelectorAll<HTMLElement>(
        ":scope > button, :scope > a",
      )) {
        if (o === b) continue;
        const q = o.getBoundingClientRect();
        if (!q.width) continue;
        const before =
          q.bottom <= r.top + 2 || (q.top < r.bottom - 2 && q.left < r.left);
        if (before)
          out.push(
            `${row.className || row.tagName}: ${o.textContent?.trim().slice(0, 20)} before Report`,
          );
      }
    }
    return out;
  });
}

async function clean(p: Page) {
  expect(await missing(p)).toEqual([]);
  expect(await misplaced(p)).toEqual([]);
}

describe("the Report button in every pop-up (FB, den#81)", () => {
  it.each([1440, 390])(
    "issue 94: one placement at %i: the top bar before the bell, first in every pop-up's footer",
    async (w) => {
      if (skip()) return;
      const p = await open("/agents", w);
      await hideWhatsNew(p);
      expect(await topBarPlacement(p, w >= 1000)).toEqual([]);
      await p.keyboard.press("Control+k");
      await p.waitForSelector(".den-pal");
      await clean(p);
      await p.keyboard.press("Escape");
      if (!(await p.isVisible("#den-status")))
        await p.click("#den-chip-fold");
      await p.click("#den-status");
      await p.waitForSelector("#den-status-drawer");
      await clean(p);
      await p.keyboard.press("Escape");
      await p.click("#den-bell");
      await p.waitForSelector("#den-bell-pop:not([hidden])");
      await clean(p);
      await p.keyboard.press("Escape");
      await p.click("#ag-start");
      await p.waitForSelector("#ag-dlg[open]");
      await clean(p);
      await p.context().close();
    },
    60_000,
  );

  it("the palette, the status drawer, the bell and the admin password ask", async () => {
    if (skip()) return;
    const p = await open("/agents");
    await hideWhatsNew(p);
    await p.keyboard.press("Control+k");
    await p.waitForSelector(".den-pal");
    await clean(p);
    await p.keyboard.press("Escape");
    await p.click("#den-status");
    await p.waitForSelector("#den-status-drawer");
    await clean(p);
    await p.keyboard.press("Escape");
    await p.click("#den-bell");
    await p.waitForSelector("#den-bell-pop:not([hidden])");
    await clean(p);
    await p.keyboard.press("Escape");
    await p.route("**/api/sudo-password/**", (r) =>
      r.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: false,
          set: false,
          backendAvailable: false,
          hasStored: false,
        }),
      }),
    );
    await p.evaluate(
      `${pageImport("/page-frame/ui/topbar.js")}.then((m) => { void m.askSudo({ command: "make install" }); })`,
    );
    await p.waitForSelector("#den-lock-pop");
    await clean(p);
    await p.click("#den-lock-pop [data-den-report]");
    await p.waitForSelector(".fb-dlg[open]");
    expect(await p.isVisible("#den-lock-pop")).toBe(true);
    await p.context().close();
  });

  it("den#143: the bell, the admin password ask and the graph's popped details have Report the moment they show, and through a repaint", async () => {
    if (skip()) return;
    const ctx = await browser!.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
    });
    await reportAtOnce(ctx);
    const p = await ctx.newPage();
    await signInPage(p, s!.stateDir, s!.base, "/graph?ws=north");
    await p.waitForFunction(
      () => !!(window as { denShell?: unknown }).denShell,
    );
    await hideWhatsNew(p);
    await p.click("#den-bell");
    await p.waitForSelector("#den-bell-pop:not([hidden])");
    await p.waitForTimeout(5_600);
    await p.keyboard.press("Escape");
    await p.waitForSelector(".dg-card");
    await p.click(".dg-card");
    await p.waitForSelector(".dg-panel:not([hidden])");
    await p.click(".dg-panel [data-popout]");
    await p.waitForSelector("dialog#dg-pop[open]");
    const tabs = p.locator('dialog#dg-pop [role="tab"][aria-selected="false"]');
    if (await tabs.count()) await tabs.first().click();
    await p.waitForTimeout(300);
    await p.keyboard.press("Escape");
    await p.route("**/api/sudo-password/**", (r) =>
      r.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: false,
          set: false,
          backendAvailable: false,
          hasStored: false,
        }),
      }),
    );
    await p.evaluate(
      `${pageImport("/page-frame/ui/topbar.js")}.then((m) => { void m.askSudo({ command: "make install" }); })`,
    );
    await p.waitForSelector("#den-lock-pop");
    await p.waitForTimeout(300);
    expect((await reportSeen(p)).sort()).toEqual(
      ["#den-bell-pop", "#den-lock-pop", "dialog#dg-pop"].sort(),
    );
    expect(await reportMisses(p)).toEqual([]);
    await ctx.close();
  }, 60_000);

  it("What's new, and Start an agent", async () => {
    if (skip()) return;
    const p = await open("/agents");
    await p.evaluate(() =>
      (window as { openChangelog?: () => void }).openChangelog?.(),
    );
    await p.waitForSelector("#cl-overlay.open");
    await clean(p);
    await p.evaluate(() =>
      (window as { closeChangelog?: () => void }).closeChangelog?.(),
    );
    await hideWhatsNew(p);
    await p.click("#ag-start");
    await p.waitForSelector("#ag-dlg[open]");
    await clean(p);
    expect(
      await p.evaluate(
        () =>
          document
            .querySelector("#ag-dlg [data-dk-start]")
            ?.parentElement?.querySelector("button, a")
            ?.matches("[data-den-report]") ?? false,
      ),
    ).toBe(true);
    await p.context().close();
  });
});
