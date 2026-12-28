import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

type Kit = {
  denShell?: {
    errorToast: (e: { message: string; retry?: () => void }) => void;
    toastAction: (m: string, l: string, f: () => void, ms: number) => void;
  };
};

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

async function toastAt(width: number, touch: boolean): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width, height: 844 },
    ...(touch ? { hasTouch: true, isMobile: true } : {}),
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  await p.clock.install();
  await signInPage(p, s!.stateDir, s!.base, "/server-agent");
  await p.waitForFunction(
    () => !!(window as unknown as Kit).denShell?.toastAction,
  );
  await p.evaluate(() =>
    (window as unknown as Kit).denShell!.toastAction(
      "Dismissed.",
      "Undo",
      () => {},
      60_000,
    ),
  );
  await p.locator("[data-toast-btn]").waitFor();
  return p;
}

function probe(p: Page, d: number, sel = "[data-toast-btn]") {
  return p.evaluate(
    ([dd, q]) => {
      const b = document.querySelector(q) as HTMLElement;
      const r = b.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const hits = [
        [cx - dd, cy],
        [cx + dd, cy],
        [cx, cy - dd],
        [cx, cy + dd],
      ].map(([x, y]) => {
        const el = document.elementFromPoint(x, y);
        return !!el && (el === b || b.contains(el));
      });
      return { w: r.width, h: r.height, hits };
    },
    [d, sel] as const,
  );
}

describe("issue 1216: a toast's action is a 44×44 tap on a phone", () => {
  it("at 390 with touch: 21 px from Undo's middle, every way, is Undo", async () => {
    if (!browser) return;
    const p = await toastAt(390, true);
    const r = await probe(p, 21);
    expect(r.hits).toEqual([true, true, true, true]);
    await p.context().close();
  });

  it("its look doesn't change: the same drawn box with and without touch", async () => {
    if (!browser) return;
    const touch = await toastAt(390, true);
    const mouse = await toastAt(390, false);
    const [a, b] = await Promise.all([probe(touch, 0), probe(mouse, 0)]);
    expect([a.w, a.h]).toEqual([b.w, b.h]);
    await Promise.all([touch.context().close(), mouse.context().close()]);
  });

  it("Retry and Copy are each 44 px high, and neither takes the other's middle", async () => {
    if (!browser) return;
    const p = await toastAt(390, true);
    await p.evaluate(() =>
      (window as unknown as Kit).denShell!.errorToast({
        message: "x",
        retry: () => {},
      }),
    );
    for (const sel of ['[data-te="retry"]', '[data-te="copy"]']) {
      const r = await probe(p, 0, sel);
      expect(r.hits).toEqual([true, true, true, true]);
      const up = await probe(p, 21, sel);
      expect(up.hits.slice(2)).toEqual([true, true]);
    }
    await p.context().close();
  });

  it("the error toast at 390 spans the screen less 16 each side, its buttons under the message and as wide as their words", async () => {
    if (!browser) return;
    const p = await toastAt(390, true);
    await p.evaluate(() =>
      (window as unknown as Kit).denShell!.errorToast({
        message: "x",
        retry: () => {},
      }),
    );
    const r = await p.evaluate(() => {
      const box = (q: string) =>
        document.querySelector(q)!.getBoundingClientRect();
      const t = box(".den-toast-err");
      const msg = box(".den-te-msg");
      const btns = ['[data-te="retry"]', '[data-te="copy"]'].map((q) => {
        const b = document.querySelector(q) as HTMLElement;
        return {
          fits: b.scrollWidth <= b.clientWidth,
          under: b.getBoundingClientRect().top >= msg.bottom,
        };
      });
      return { left: t.left, width: t.width, btns };
    });
    expect(r).toEqual({
      left: 16,
      width: 358,
      btns: [
        { fits: true, under: true },
        { fits: true, under: true },
      ],
    });
    await p.context().close();
  });

  it("the error toast's close is a 44×44 tap too", async () => {
    if (!browser) return;
    const p = await toastAt(390, true);
    await p.evaluate(() =>
      (window as unknown as Kit).denShell!.errorToast({ message: "x" }),
    );
    const r = await probe(p, 21, '[data-te="close"]');
    expect(r.hits).toEqual([true, true, true, true]);
    await p.context().close();
  });
});
