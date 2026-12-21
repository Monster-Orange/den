import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page, Route } from "playwright";
import { signInPage } from "../server/helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "../server/helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let s: AgentsPageServer | null = null;
let browser: Browser | null = null;

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    browser = await launchBrowser(pw.chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
}, 120_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
}, 90_000);

const SHELL_CSS = "/kit/settings-shell.css";
const SETTINGS = {
  path: "/?settings=agents",
  dialog: "dialog#dn-settings[open]",
};
const ACCOUNT = {
  path: "/?account=appearance",
  dialog: "dialog#dn-account[open]",
};

describe("Settings and Account open with their styles in place", () => {
  const withStyles = async (
    answer: (route: Route) => Promise<void>,
    run: (p: Page, asked: Promise<void>) => Promise<void>,
  ) => {
    if (!browser || !s) return;
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      reducedMotion: "reduce",
    });
    try {
      const p = await ctx.newPage();
      let seen: () => void = () => undefined;
      const asked = new Promise<void>((r) => (seen = r));
      await p.route(
        (u) => u.pathname === SHELL_CSS,
        (route) => {
          seen();
          return answer(route);
        },
      );
      await run(p, asked);
    } finally {
      await ctx.close();
    }
  };

  it.each([
    ["Settings", SETTINGS],
    ["Account", ACCOUNT],
  ])(
    "%s stays closed while its styles are on the way, then opens and does not move",
    async (_name, at) => {
      let land: () => void = () => undefined;
      const landed = new Promise<void>((r) => (land = r));
      await withStyles(
        async (route) => {
          await landed;
          await route.continue();
        },
        async (p, asked) => {
          await signInPage(p, s!.stateDir, s!.base, at.path, {
            waitUntil: "domcontentloaded",
          });
          await asked;
          const early = await p
            .locator(at.dialog)
            .waitFor({ timeout: 2_500 })
            .then(
              () => true,
              () => false,
            );
          land();
          expect(early).toBe(false);
          const dialog = p.locator(at.dialog);
          await dialog.waitFor({ timeout: 30_000 });
          const foot = dialog.locator('[data-dn-foot="save"]');
          const target = (await foot.count()) ? foot : dialog;
          const first = await target.boundingBox();
          await p.waitForFunction(() =>
            [...document.querySelectorAll("link[rel=stylesheet]")].every(
              (l) => (l as HTMLLinkElement).sheet,
            ),
          );
          expect(await target.boundingBox()).toEqual(first);
        },
      );
    },
    60_000,
  );

  it("a style file that fails does not keep Settings closed", async () => {
    await withStyles(
      (route) => route.abort(),
      async (p) => {
        await signInPage(p, s!.stateDir, s!.base, SETTINGS.path, {
          waitUntil: "domcontentloaded",
        });
        await p.locator(SETTINGS.dialog).waitFor({ timeout: 30_000 });
      },
    );
  }, 60_000);

  it("a style file that never answers does not keep Settings closed", async () => {
    await withStyles(
      () => Promise.resolve(),
      async (p) => {
        await signInPage(p, s!.stateDir, s!.base, SETTINGS.path, {
          waitUntil: "domcontentloaded",
        });
        await p.locator(SETTINGS.dialog).waitFor({ timeout: 30_000 });
      },
    );
  }, 60_000);
});
