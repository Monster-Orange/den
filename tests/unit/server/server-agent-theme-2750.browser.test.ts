import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

type Scheme = "light" | "dark";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
const shots = process.env.DEN_SHOTS_DIR;

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({ fresh: true });
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

async function open(scheme: Scheme, width = 1280, height = 800) {
  const ctx = await browser!.newContext({
    viewport: { width, height },
    colorScheme: scheme,
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await p.route("**/vendor/xterm.mjs*", async (route) => {
    await held;
    await route.continue();
  });
  await signInPage(p, s!.stateDir, s!.base, "/server-agent");
  return { p, release };
}

const colours = (p: Page) =>
  p.evaluate(() => {
    const probe = document.createElement("i");
    document.body.appendChild(probe);
    const resolve = (v: string) => {
      probe.style.color = `var(${v})`;
      return getComputedStyle(probe).color;
    };
    const sunken = resolve("--sunken");
    const text = resolve("--text");
    probe.remove();
    const bg = (sel: string) => {
      const el = document.querySelector(sel);
      return el ? getComputedStyle(el).backgroundColor : null;
    };
    const rows = document.querySelector(".sa-term .xterm-rows");
    return {
      mode: document.documentElement.dataset.mode,
      sunken,
      text,
      pane: bg(".sa-term"),
      term: bg(".sa-term .xterm-scrollable-element"),
      rows: rows ? getComputedStyle(rows).color : null,
    };
  });

const light = (rgb: string) => {
  const [r, g, b] = rgb.match(/\d+/g)!.map(Number);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

async function settle<T>(read: () => Promise<T>, want: T) {
  const end = Date.now() + 5_000;
  let got = await read();
  while (JSON.stringify(got) !== JSON.stringify(want) && Date.now() < end) {
    await new Promise((r) => setTimeout(r, 50));
    got = await read();
  }
  expect(got).toEqual(want);
}

async function themed(p: Page, scheme: Scheme) {
  await settle(
    async () => {
      const c = await colours(p);
      return {
        mode: c.mode,
        pane: c.pane === c.sunken,
        term: c.term === c.sunken,
        rows: c.rows === c.text,
      };
    },
    { mode: scheme, pane: true, term: true, rows: true },
  );
  const c = await colours(p);
  expect(light(c.sunken) > 128).toBe(scheme === "light");
}

async function shoot(p: Page, name: string) {
  if (shots) await p.screenshot({ path: path.join(shots, `${name}.png`) });
}

describe("2750: the setup agent's terminal pane follows the theme", () => {
  for (const scheme of ["dark", "light"] as const)
    it(`is ${scheme} from first paint, before and after the terminal starts`, async () => {
      if (!browser) return;
      for (const [device, w, h] of [
        ["laptop", 1280, 800],
        ["phone", 390, 844],
      ] as const) {
        const { p, release } = await open(scheme, w, h);
        await p.waitForSelector(".sa-term");
        const before = await colours(p);
        expect(before.term).toBeNull();
        expect(before.pane).toBe(before.sunken);
        expect(light(before.sunken) > 128).toBe(scheme === "light");
        await shoot(p, `before-start-${device}-${scheme}`);
        release();
        await p.waitForSelector(".sa-term .xterm-rows", { timeout: 20_000 });
        await themed(p, scheme);
        await shoot(p, `after-start-${device}-${scheme}`);
        await p.context().close();
      }
    }, 90_000);

  it("changes colours when the theme is switched while the page is open", async () => {
    if (!browser) return;
    const { p, release } = await open("light");
    release();
    await p.waitForSelector(".sa-term .xterm-rows", { timeout: 20_000 });
    await themed(p, "light");
    await p.emulateMedia({ colorScheme: "dark" });
    await themed(p, "dark");
    await shoot(p, "switched-laptop-dark");
    await p.emulateMedia({ colorScheme: "light" });
    await themed(p, "light");
    await p.context().close();
  }, 60_000);

  it("changes colours when the theme's stylesheet is replaced", async () => {
    if (!browser) return;
    const { p, release } = await open("dark");
    release();
    await p.waitForSelector(".sa-term .xterm-rows", { timeout: 20_000 });
    await themed(p, "dark");
    await p.evaluate(() => {
      const style = document.createElement("style");
      style.textContent = ':root[data-mode="dark"] { --sunken: #102030; }';
      document.head.appendChild(style);
      window.dispatchEvent(
        new CustomEvent("den:appearance", { detail: { what: "css" } }),
      );
    });
    await settle(async () => (await colours(p)).term, "rgb(16, 32, 48)");
    await p.context().close();
  }, 60_000);
});
