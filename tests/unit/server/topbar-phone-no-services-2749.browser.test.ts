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

const shots = process.env.DEN_SHOTS_DIR;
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
  s = await startAgentsPageServer({ fresh: true });
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

const PAGES = [
  ["coach", "/server-agent?tab=coach", "#sa-open:not([hidden])"],
  ["projects", "/local-dev", "#den-status:not([aria-busy='true'])"],
] as const;

async function open(
  url: string,
  ready: string,
  scheme: "light" | "dark",
): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 390, height: 844 },
    colorScheme: scheme,
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  await signInPage(p, s!.stateDir, s!.base, url);
  await p.waitForSelector("#den-status:not([aria-busy='true'])", {
    state: "attached",
    timeout: 20_000,
  });
  if (ready.startsWith("#sa-")) {
    const startIt = p.locator('#sa-body [data-act="start"]');
    await p
      .locator(`${ready}, #sa-body [data-act="start"]`)
      .first()
      .waitFor({ state: "attached" });
    if (await startIt.count()) await startIt.dispatchEvent("click");
  }
  await p.waitForSelector(ready, { state: "attached", timeout: 30_000 });
  await p.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
  return p;
}

function cutInTopBar(p: Page): Promise<string[]> {
  return p.evaluate(() => {
    const top = document.querySelector("header")!;
    const out: string[] = [];
    for (const el of top.querySelectorAll<HTMLElement>("*")) {
      const box = el.getBoundingClientRect();
      if (box.width < 2 || box.height < 2) continue;
      const own = [...el.childNodes].some(
        (n) => n.nodeType === 3 && (n.textContent ?? "").trim(),
      );
      if (!own) continue;
      const range = document.createRange();
      range.selectNodeContents(el);
      let cut = range.getBoundingClientRect().width > box.width + 0.5;
      for (
        let up: Element | null = el;
        up && up !== top;
        up = up.parentElement
      ) {
        if (getComputedStyle(up).overflowX === "visible") continue;
        const clip = up.getBoundingClientRect();
        if (box.right > clip.right + 1 || box.left < clip.left - 1) cut = true;
      }
      if (cut) out.push(el.id || el.className || el.tagName);
    }
    return out;
  });
}

describe("2749: a phone, a project with no services", () => {
  for (const [name, url, ready] of PAGES)
    for (const scheme of ["light", "dark"] as const)
      it(`${name}, ${scheme}: nothing in the top bar is cut and the search is an icon`, async () => {
        if (!browser) return;
        const p = await open(url, ready, scheme);
        if (shots)
          await p.screenshot({
            path: path.join(shots, `phone-no-services-${name}-${scheme}.png`),
          });
        expect(await cutInTopBar(p)).toEqual([]);
        const search = await p.$eval("#den-search", (el) => {
          const b = el.getBoundingClientRect();
          return {
            width: b.width,
            words: [...el.querySelectorAll("span:not(:has(svg)), kbd")].filter(
              (w) => {
                const r = w.getBoundingClientRect();
                return r.width > 1 && r.height > 1;
              },
            ).length,
          };
        });
        expect(search.width).toBeLessThanOrEqual(60);
        expect(search.words).toBe(0);
        await p.click("#den-chip-fold");
        const listed = await p.$eval("#den-status", (el) => {
          const b = el.getBoundingClientRect();
          const text = [...el.querySelectorAll("span")].find((e) =>
            e.textContent?.trim(),
          )!;
          const r = document.createRange();
          r.selectNodeContents(text);
          return {
            shown: b.width > 1 && b.height > 1,
            whole:
              r.getBoundingClientRect().width <=
              text.getBoundingClientRect().width + 0.5,
            inside: b.left >= 0 && b.right <= 390,
          };
        });
        expect(listed).toEqual({ shown: true, whole: true, inside: true });
        await p.context().close();
      }, 60_000);
});
