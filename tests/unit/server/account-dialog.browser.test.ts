import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";

let s: AgentsPageServer | null = null;
let browser: Browser | null = null;

const DIALOG = 'dialog[data-dn-param="account"]';

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [s],
  });
});

async function page(at: string): Promise<Page> {
  const context = await browser!.newContext({ reducedMotion: "reduce" });
  await signIn(context, s!.stateDir, s!.base);
  const p = await context.newPage();
  await p.goto(`${s!.base}${at}`);
  await p.waitForFunction(() => "denShell" in window, undefined, {
    timeout: 20_000,
  });
  return p;
}

const panes = (p: Page) =>
  p.$$eval(`${DIALOG} section[data-dn-pane]`, (els) =>
    els.map((e) => e.getAttribute("data-dn-pane")),
  );
const filled = (p: Page, pane: string) =>
  p.waitForFunction(
    ([sel, pane]) => {
      const sec = document.querySelector(
        `${sel} section[data-dn-pane="${pane}"]`,
      ) as HTMLElement | null;
      return !!sec && !sec.hidden && !!sec.lastElementChild?.childElementCount;
    },
    [DIALOG, pane] as const,
    { timeout: 10_000 },
  );

describe("Den's Account pop-up", () => {
  it("?account=profile opens it from the address, on Profile", async () => {
    if (!browser) return;
    const p = await page("/?account=profile");
    await p.waitForSelector(`${DIALOG}[open]`, { timeout: 10_000 });
    await filled(p, "profile");
    expect(await panes(p)).toEqual([
      "profile",
      "access",
      "devices",
      "notifications",
    ]);
    expect(
      await p.evaluate(() =>
        new URLSearchParams(location.search).get("account"),
      ),
    ).toBe("profile");
    await p.context().close();
  }, 60_000);

  it("panes handed in with setAccountPanes appear and load", async () => {
    if (!browser) return;
    const p = await page("/");
    expect(await p.locator(DIALOG).count()).toBe(0);
    await p.evaluate(() =>
      (
        window as unknown as {
          denShell: { openAccount: (pane: string) => Promise<unknown> };
        }
      ).denShell.openAccount("profile"),
    );
    await p.waitForSelector(`${DIALOG}[open]`, { timeout: 10_000 });
    await p.keyboard.press("Escape");
    await p.waitForFunction(
      (sel) => !(document.querySelector(sel) as HTMLDialogElement | null)?.open,
      DIALOG,
      { timeout: 5_000 },
    );
    await p.evaluate(`(async () => {
      const shellJs = document.querySelector('script[src*="/shell.js"]');
      const m = await import("/account-dialog.js" + new URL(shellJs.src).search);
      m.setAccountPanes({
        ids: ["profile", "probe"],
        load: (pane, body) => {
          body.innerHTML = '<p data-probe="' + pane + '"></p>';
        },
      });
      await window.denShell.openAccount("probe");
    })()`);
    await p.waitForSelector(`${DIALOG}[open]`, { timeout: 10_000 });
    expect(await panes(p)).toEqual(["profile", "probe"]);
    await filled(p, "probe");
    expect(
      await p
        .locator(`${DIALOG} section[data-dn-pane="probe"] [data-probe="probe"]`)
        .count(),
    ).toBe(1);
    await p.context().close();
  }, 60_000);

  it("Esc closes it and drops the account parameter", async () => {
    if (!browser) return;
    const p = await page("/?account=profile");
    await p.waitForSelector(`${DIALOG}[open]`, { timeout: 10_000 });
    await filled(p, "profile");
    await p.click(`${DIALOG} [data-dn-search]`);
    await p.keyboard.press("Escape");
    await p.waitForFunction(
      (sel) => !(document.querySelector(sel) as HTMLDialogElement | null)?.open,
      DIALOG,
      { timeout: 5_000 },
    );
    await p.waitForFunction(
      () => !new URLSearchParams(location.search).has("account"),
      undefined,
      { timeout: 5_000 },
    );
    expect(await p.locator(`${DIALOG}[open]`).count()).toBe(0);
    await p.context().close();
  }, 60_000);
});
