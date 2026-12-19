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
  const startIt = p.locator('#sa-body [data-act="start"]');
  await p.locator(`${PANE}, #sa-body [data-act="start"]`).first().waitFor();
  if (await startIt.isVisible()) await startIt.click();
  return { p, release };
}

const PANE = "#sa-pane > [data-id]";
const STARTED = "#sa-pane textarea";

async function painted(p: Page) {
  const png = (await p.locator(PANE).screenshot()).toString("base64");
  return p.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const img = await createImageBitmap(new Blob([bytes]));
    const canvas = new OffscreenCanvas(img.width, img.height);
    const g = canvas.getContext("2d")!;
    g.drawImage(img, 0, 0);
    const common = (x: number, y: number, w: number, h: number) => {
      const d = g.getImageData(x, y, w, h).data;
      const seen = new Map<string, number>();
      for (let i = 0; i < d.length; i += 4) {
        const k = `rgb(${d[i]}, ${d[i + 1]}, ${d[i + 2]})`;
        seen.set(k, (seen.get(k) ?? 0) + 1);
      }
      let top = { colour: "", count: 0 };
      for (const [colour, count] of seen)
        if (count > top.count) top = { colour, count };
      return top.colour;
    };
    const probe = document.createElement("i");
    document.body.appendChild(probe);
    const token = (name: string) => {
      probe.style.color = `var(${name})`;
      return getComputedStyle(probe).color;
    };
    const want = { sunken: token("--sunken"), text: token("--text") };
    probe.remove();
    return {
      ...want,
      mode: document.documentElement.dataset.mode,
      back: common(img.width - 80, img.height - 40, 30, 20),
      ink: common(12, 10, 80, 12),
    };
  }, png);
}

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

async function start(p: Page, release: () => void) {
  release();
  await p.waitForSelector(STARTED, { state: "attached", timeout: 20_000 });
  s!.made[0].emit(`\x1b[H${"\u2588".repeat(30)}\r\n\r\n\r\n`);
}

async function themed(p: Page, scheme: Scheme) {
  await settle(
    async () => {
      const c = await painted(p);
      return {
        mode: c.mode,
        back: c.back === c.sunken,
        ink: c.ink === c.text,
      };
    },
    { mode: scheme, back: true, ink: true },
  );
  const c = await painted(p);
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
        await p.waitForSelector(PANE);
        const before = await painted(p);
        expect(await p.locator(STARTED).count()).toBe(0);
        expect(before.back).toBe(before.sunken);
        expect(light(before.sunken) > 128).toBe(scheme === "light");
        await shoot(p, `before-start-${device}-${scheme}`);
        await start(p, release);
        await themed(p, scheme);
        await shoot(p, `after-start-${device}-${scheme}`);
        await p.context().close();
      }
    }, 90_000);

  it("changes colours when the theme is switched while the page is open", async () => {
    if (!browser) return;
    const { p, release } = await open("light");
    await start(p, release);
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
    await start(p, release);
    await themed(p, "dark");
    await p.evaluate(() => {
      const style = document.createElement("style");
      style.textContent = ':root[data-mode="dark"] { --sunken: #102030; }';
      document.head.appendChild(style);
      window.dispatchEvent(
        new CustomEvent("den:appearance", { detail: { what: "css" } }),
      );
    });
    await settle(async () => (await painted(p)).back, "rgb(16, 32, 48)");
    await p.context().close();
  }, 60_000);

  it("stops following the theme when its terminal is closed", async () => {
    if (!browser) return;
    const { p, release } = await open("dark");
    await p.addInitScript(() => {
      const live = new Set<unknown>();
      const add = window.addEventListener.bind(window);
      const remove = window.removeEventListener.bind(window);
      window.addEventListener = ((
        type: string,
        fn: EventListener,
        o?: boolean,
      ) => {
        if (type === "den:appearance") live.add(fn);
        add(type, fn, o);
      }) as typeof window.addEventListener;
      window.removeEventListener = ((
        type: string,
        fn: EventListener,
        o?: boolean,
      ) => {
        if (type === "den:appearance") live.delete(fn);
        remove(type, fn, o);
      }) as typeof window.removeEventListener;
      Object.assign(window, { appearanceListeners: () => live.size });
    });
    await p.reload();
    await start(p, release);
    const listeners = () =>
      p.evaluate(() =>
        (
          window as unknown as { appearanceListeners: () => number }
        ).appearanceListeners(),
      );
    const open1 = await listeners();
    await p.route("**/api/server-agent", async (route) => {
      const r = await route.fetch();
      const status = (await r.json()) as Record<string, unknown>;
      await route.fulfill({
        response: r,
        json: { ...status, state: "idle", sessionId: null, fresh: false },
      });
    });
    await p.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    await p.waitForSelector(PANE, { state: "detached" });
    expect(await listeners()).toBe(open1 - 1);
    await p.context().close();
  }, 60_000);
});
