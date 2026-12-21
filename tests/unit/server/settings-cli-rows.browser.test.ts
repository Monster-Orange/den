import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { footerSaved, openMore, openSettingRow, pressFooterSave } from "./helpers/settings-popup.js";
import { kitT } from "../../../packages/den-ui/src/strings.js";

jest.setTimeout(60_000);

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    const engine =
      process.env.DEN_HELPERS_BROWSER === "webkit" ? "webkit" : "chromium";
    browser = await launchBrowser(pw[engine]);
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

async function settings(): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  await p.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const st = document.createElement("style");
      st.textContent = "#cl-overlay{display:none!important}";
      document.head.appendChild(st);
    });
  });
  await signInPage(p, s!.stateDir, s!.base, "/");
  await openSettingRow(p, s!.base, "cli.cli_tabs");
  return p;
}

async function show(p: Page, cat: string, first: string) {
  await openSettingRow(p, s!.base, first);
  expect(
    await p.locator(`dialog[open] section[data-pane="${cat}"]`).isVisible(),
  ).toBe(true);
}

const ctl = (p: Page, id: string) =>
  p.locator(`dialog[open] [data-entry="${id}"] input`);

async function savedMark(p: Page, id: string) {
  await p.waitForSelector(`dialog[open] [data-entry="${id}"]:not([aria-busy])`);
  await footerSaved(p, kitT("en", "kit.dn.savedNow"));
  expect(
    await p.locator(`dialog[open] [data-entry="${id}"] [role="alert"]`).count(),
  ).toBe(0);
}

async function setNumber(p: Page, id: string, v: number) {
  const saved = p.waitForResponse(
    (r) =>
      r.url().endsWith("/api/settings") &&
      r.request().method() === "POST" &&
      JSON.stringify(r.request().postDataJSON() ?? {}).includes(`:${v}`),
  );
  await ctl(p, id).fill(String(v));
  await ctl(p, id).blur();
  await pressFooterSave(p);
  const body = (await saved).request().postDataJSON();
  await savedMark(p, id);
  return body;
}

describe("MODE-5: Settings rows that were the command line's", () => {
  it("switches and numbers, saved, and shown again after a reload", async () => {
    if (skip()) return;
    const p = await settings();
    const posts: unknown[] = [];
    p.on("request", (r) => {
      if (r.url().endsWith("/api/settings") && r.method() === "POST")
        posts.push(r.postDataJSON());
    });
    expect(await ctl(p, "cli.cli_tabs").isChecked()).toBe(false);
    const tabs = p.waitForResponse(
      (r) =>
        r.url().endsWith("/api/settings") && r.request().method() === "POST",
    );
    await ctl(p, "cli.cli_tabs").check();
    await pressFooterSave(p);
    expect((await tabs).request().postDataJSON()).toEqual({ cli_tabs: true });
    await savedMark(p, "cli.cli_tabs");
    await openMore(p);
    expect(await setNumber(p, "cli.log_window_lines", 50000)).toEqual({
      log_window_lines: 50000,
    });
    await show(p, "agents", "agents.pane_reconnect");
    expect(await setNumber(p, "agents.pane_reconnect", 20)).toEqual({
      panes_reconnect: { max_failures: 20 },
    });
    await show(p, "server", "server.crash_loop_wait");
    expect(await setNumber(p, "server.crash_loop_wait", 600)).toEqual({
      crash_loop: { max_wait_seconds: 600 },
    });
    expect(posts).toEqual([
      { cli_tabs: true },
      { log_window_lines: 50000 },
      { panes_reconnect: { max_failures: 20 } },
      { crash_loop: { max_wait_seconds: 600 } },
    ]);
    await p.reload();
    await openMore(p);
    await p.waitForSelector(
      'dialog[open] [data-entry="server.crash_loop_wait"] input',
    );
    expect(await ctl(p, "server.crash_loop_wait").inputValue()).toBe("600");
    expect(await ctl(p, "server.crash_loop").inputValue()).toBe("5");
    await show(p, "server", "cli.cli_tabs");
    await openMore(p);
    expect(await ctl(p, "cli.cli_tabs").isChecked()).toBe(true);
    expect(await ctl(p, "cli.log_window_lines").inputValue()).toBe("50000");
    await show(p, "agents", "agents.pane_reconnect");
    expect(await ctl(p, "agents.pane_reconnect").inputValue()).toBe("20");
    await s!.settings({
      cli_tabs: null,
      log_window_lines: null,
      panes_reconnect: { max_failures: null },
      crash_loop: { max_wait_seconds: null },
    });
    await p.context().close();
  });

  it("a redraw while a save is out keeps the new value, so one change saves once (issue 424)", async () => {
    if (skip()) return;
    const p = await settings();
    const posts: unknown[] = [];
    let hold: Promise<void> | null = null;
    let release = () => {};
    const holdSaves = () => {
      hold = new Promise<void>((r) => (release = r));
    };
    await p.route("**/api/settings", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      posts.push(route.request().postDataJSON());
      if (hold) await hold;
      await route.continue();
    });
    const sent = async (n: number) => {
      for (let i = 0; i < 200 && posts.length < n; i++)
        await new Promise((r) => setTimeout(r, 25));
      expect(posts.length).toBe(n);
    };
    const redraw = () =>
      p.evaluate(() => window.dispatchEvent(new CustomEvent("den:settings")));
    const popupGone = () =>
      p.waitForSelector("den-busy", { state: "detached" });
    try {
      await openMore(p);
      holdSaves();
      expect(await ctl(p, "cli.cli_tabs").isChecked()).toBe(false);
      await ctl(p, "cli.cli_tabs").click();
      await pressFooterSave(p);
      await sent(1);
      await redraw();
      expect(await ctl(p, "cli.cli_tabs").isChecked()).toBe(true);
      await ctl(p, "cli.cli_tabs").check();
      release();
      await savedMark(p, "cli.cli_tabs");
      await popupGone();
      holdSaves();
      await ctl(p, "cli.log_window_lines").fill("40000");
      await ctl(p, "cli.log_window_lines").blur();
      await pressFooterSave(p);
      await sent(2);
      await redraw();
      expect(await ctl(p, "cli.log_window_lines").inputValue()).toBe("40000");
      release();
      await savedMark(p, "cli.log_window_lines");
    } finally {
      release();
    }
    expect(posts).toEqual([{ cli_tabs: true }, { log_window_lines: 40000 }]);
    expect(await ctl(p, "cli.cli_tabs").isChecked()).toBe(true);
    await p.waitForFunction(
      (sel) => (document.querySelector(sel) as HTMLInputElement | null)?.value === "40000",
      'dialog[open] [data-entry="cli.log_window_lines"] input',
      { timeout: 10_000 },
    );
    expect(await ctl(p, "cli.log_window_lines").inputValue()).toBe("40000");
    await p.unroute("**/api/settings");
    await s!.settings({ cli_tabs: null, log_window_lines: null });
    await p.context().close();
  });

  it("every row of these is a control, none read-only", async () => {
    if (skip()) return;
    const p = await settings();
    for (const [cat, ids] of [
      ["server", ["cli.local_dev", "cli.cli_tabs", "cli.log_window_lines"]],
      [
        "agents",
        [
          "agents.pane_reconnect",
          "agents.pane_reconnect_window",
          "agents.pane_reconnect_wait",
        ],
      ],
      [
        "server",
        [
          "server.crash_loop",
          "server.crash_loop_minutes",
          "server.crash_loop_wait",
        ],
      ],
    ] as const) {
      await show(p, cat, ids[0]);
      for (const id of ids)
        expect([id, await ctl(p, id).evaluate((e) => e.tagName)]).toEqual([
          id,
          "INPUT",
        ]);
    }
    await p.context().close();
  });
});
