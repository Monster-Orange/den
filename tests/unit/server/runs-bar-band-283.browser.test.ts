import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type ChildProcess } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { Browser } from "playwright";
import { startDenServer } from "../../child-servers.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";

const ENGINE = path.resolve(__dirname, "../../..");
const BROWSERS = ["chromium", "webkit"] as const;
const WIDTHS = [1280, 390] as const;
const SETTINGS = "/?settings=general";
const PAGES = [
  "/",
  "/services",
  "/agents",
  "/environments",
  "/verify",
  "/logs",
  SETTINGS,
] as const;
const WHEEL_AT = { x: (w: number) => (w > 720 ? 760 : w / 2), y: 400 };
const browsers: Partial<Record<(typeof BROWSERS)[number], Browser>> = {};
let tmp = "";
let port = 0;
let server: ChildProcess | undefined;

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    for (const b of BROWSERS) browsers[b] = await launchBrowser(pw[b]);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-283-")));
  const root = path.join(tmp, "dist");
  fs.cpSync(path.join(ENGINE, "examples", "distribution"), root, {
    recursive: true,
  });
  const started = await startDenServer(
    path.join(ENGINE, "node_modules", ".bin", "tsx"),
    [path.join(ENGINE, "src", "ui", "server", "index.ts")],
    {
      cwd: root,
      env: {
        ...process.env,
        DEN_ROOT: root,
        DEN_ENGINE_ROOT: ENGINE,
        DEN_EDGE_DIR: path.join(tmp, "edge-state"),
        ACME_HOME: path.join(tmp, "home", ".acme"),
        DEN_HOME: path.join(tmp, "home", ".den"),
        HOME: path.join(tmp, "home"),
        DEN_NO_OPEN: "1",
        ACME_NO_OPEN: "1",
        NO_COLOR: "1",
      },
    },
  );
  server = started.server;
  port = started.port;
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: Object.values(browsers),
    servers: server ? [server] : [],
    after: () => fs.rmSync(tmp, { recursive: true, force: true }),
  });
});

async function bandUnderDock(
  b: Browser,
  url: string,
  width: number,
): Promise<{
  settled: number;
  wheeled: number;
  scroll: { before: [number, number]; after: [number, number] };
}> {
  const ctx = await b.newContext({ viewport: { width, height: 800 } });
  try {
    await signIn(
      ctx,
      path.join(tmp, "home", ".acme"),
      `http://localhost:${port}`,
    );
    const p = await ctx.newPage();
    await p.goto(`http://localhost:${port}${url}`);
    await p.waitForSelector("#den-dock");
    if (url === SETTINGS)
      await p.waitForSelector(
        'dialog#dn-settings[open] section[data-pane="general"]:not([hidden]) [data-entry]',
      );
    await p.waitForLoadState("networkidle");
    const band = () =>
      p.evaluate(() => {
        const r = document.getElementById("den-dock")!.getBoundingClientRect();
        return Math.round((window.innerHeight - r.bottom) * 10) / 10;
      });
    const scrolls = () =>
      p.evaluate((): [number, number] => {
        const pane = document.querySelector(
          "dialog#dn-settings[open] section[data-pane]:not([hidden])",
        );
        const area =
          pane?.parentElement ?? document.getElementById("den-content")!;
        return [Math.round(area.scrollTop), Math.round(window.scrollY)];
      });
    const settled = await band();
    const before = await scrolls();
    await p.mouse.move(WHEEL_AT.x(width), WHEEL_AT.y);
    for (let i = 0; i < 6; i++) await p.mouse.wheel(0, 2000);
    await p.waitForFunction(
      () => {
        const w = window as unknown as { __scroll283?: string };
        const pane = document.querySelector(
          "dialog#dn-settings[open] section[data-pane]:not([hidden])",
        );
        const area =
          pane?.parentElement ?? document.getElementById("den-content")!;
        const now = `${area.scrollTop}|${window.scrollY}`;
        const same = w.__scroll283 === now;
        w.__scroll283 = now;
        return same;
      },
      undefined,
      { polling: 150 },
    );
    return {
      settled,
      wheeled: await band(),
      scroll: { before, after: await scrolls() },
    };
  } finally {
    await ctx.close();
  }
}

describe("issue 283: the Runs bar sits at the window's bottom edge", () => {
  for (const b of BROWSERS)
    for (const w of WIDTHS)
      it(`${b} at ${w} px: no band under the Runs bar on any page`, async () => {
        const browser = browsers[b];
        if (!browser) return;
        const seen: Record<string, number> = {};
        for (const url of PAGES) {
          const m = await bandUnderDock(browser, url, w);
          const worst =
            Math.abs(m.settled) >= Math.abs(m.wheeled) ? m.settled : m.wheeled;
          seen[url] = Math.abs(worst) <= 0.5 ? 0 : worst;
          if (url === SETTINGS) {
            expect(m.scroll.after[0]).toBeGreaterThan(m.scroll.before[0]);
            expect(m.scroll.after[1]).toBe(0);
          }
        }
        expect(seen).toEqual(Object.fromEntries(PAGES.map((u) => [u, 0])));
      }, 180_000);
});
