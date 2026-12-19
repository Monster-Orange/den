import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "../server/helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "../server/helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";
import { seeWhatsNew } from "../server/helpers/whats-new-seen.js";

const ENGINES = ["chromium", "webkit"] as const;
const MODES = [
  { name: "light chosen", attr: "light", scheme: "dark", dark: false },
  { name: "dark chosen", attr: "dark", scheme: "light", dark: true },
  { name: "dark from the system", attr: null, scheme: "dark", dark: true },
  { name: "light from the system", attr: null, scheme: "light", dark: false },
] as const;

const browsers = new Map<string, Browser>();
let s: AgentsPageServer;

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    for (const e of ENGINES) browsers.set(e, await launchBrowser(pw[e]));
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [...browsers.values()], servers: [s] });
});

const MENU = `<div class="den-pop" id="t3228" role="menu" style="left:200px;top:120px">
<button type="button" class="den-mi" data-row="plain" role="menuitem"><span>Plain</span></button>
<button type="button" class="den-mi" data-row="checked" role="menuitemradio" aria-checked="true"><span>Checked</span></button>
<button type="button" class="den-mi" data-row="red" role="menuitem" style="color:var(--bad)"><span>Red</span></button>
</div>`;

const colors = (p: Page, row: string) =>
  p.evaluate((row) => {
    const paint = document.createElement("canvas").getContext("2d")!;
    const lum = (css: string) => {
      paint.fillStyle = css;
      paint.fillRect(0, 0, 1, 1);
      const [r, g, b] = [...paint.getImageData(0, 0, 1, 1).data].map((v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const el = document.querySelector<HTMLElement>(`[data-row="${row}"]`)!;
    const bg = getComputedStyle(el).backgroundColor;
    const sunken = document.createElement("i");
    sunken.style.background = "var(--sunken)";
    el.parentElement!.append(sunken);
    const sunkenBg = getComputedStyle(sunken).backgroundColor;
    sunken.remove();
    const ratio = (a: string, b: string) => {
      const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
      return (x + 0.05) / (y + 0.05);
    };
    return {
      bg,
      sunkenBg,
      row: lum(bg),
      menu: lum(getComputedStyle(el.parentElement!).backgroundColor),
      text: ratio(getComputedStyle(el).color, bg),
      tick: ratio(getComputedStyle(el, "::after").color, bg),
    };
  }, row);

describe.each(ENGINES)("the highlighted menu row: %s", (engine) => {
  it.each(MODES)(
    "$name",
    async (mode) => {
      if (!browsers.size) return;
      const ctx = await browsers.get(engine)!.newContext({
        viewport: { width: 1280, height: 800 },
        colorScheme: mode.scheme,
        reducedMotion: "reduce",
      });
      try {
        await signIn(ctx, s.stateDir, s.base);
        await seeWhatsNew(ctx, s.base);
        const p = await ctx.newPage();
        await p.goto(`${s.base}/agents`);
        await p.locator("#den-menu-btn").waitFor({ state: "attached" });
        await p.evaluate(
          ([attr, html]) => {
            const root = document.documentElement;
            if (attr) root.setAttribute("data-mode", attr);
            document.body.insertAdjacentHTML("beforeend", html!);
          },
          [mode.attr, MENU] as const,
        );
        for (const row of ["plain", "checked", "red"]) {
          for (const how of ["hover", "focus"] as const) {
            const el = p.locator(`[data-row="${row}"]`);
            await p.mouse.move(0, 0);
            await p.evaluate(() =>
              (document.activeElement as HTMLElement | null)?.blur(),
            );
            await el[how]();
            const c = await colors(p, row);
            if (mode.dark) {
              expect(c.row).toBeGreaterThan(c.menu);
              expect((c.row + 0.05) / (c.menu + 0.05)).toBeGreaterThanOrEqual(
                1.35,
              );
            } else expect(c.bg).toBe(c.sunkenBg);
            expect(c.text).toBeGreaterThanOrEqual(4.5);
            if (row === "checked") expect(c.tick).toBeGreaterThanOrEqual(4.5);
          }
        }
      } finally {
        await ctx.close();
      }
    },
    90_000,
  );
});
