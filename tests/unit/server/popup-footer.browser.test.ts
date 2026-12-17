import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { footerOf } from "../../../packages/den-ui/src/settings-contract.js";
import { FOOTERS } from "./fixtures/popup-footers.js";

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
  s = await startAgentsPageServer({});
}, 60_000);
afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

const POPUPS = [
  ["settings", "/?settings=general", "dialog#dn-settings[open]"],
  ["account", "/?account=profile", "dialog#dn-account[open]"],
] as const;

async function footer(lang: string, width: number, next: string, sel: string) {
  await s!.settings({ language: lang });
  const p: Page = await browser!.newPage({ viewport: { width, height: width < 600 ? 844 : 860 } });
  await signInPage(p, s!.stateDir, s!.base, next);
  await p.waitForSelector(sel, { timeout: 15_000 });
  await p.waitForFunction((sel) => !!document.querySelector(`${sel} [data-den-report], ${sel} [data-dk-report-open]`), sel, { timeout: 10_000 });
  const f = await footerOf(p as never, sel);
  await p.close();
  return f;
}

describe("the Settings and Account footers have one Report, at the start, with its full label, then the cross link", () => {
  for (const [name, next, sel] of POPUPS)
    for (const lang of ["en", "es", "ja"])
      for (const width of [1280, 390])
        it(`${name}, ${lang}, ${width}px`, async () => {
          if (!browser) return;
          const got = await footer(lang, width, next, sel);
          if (process.env.DEN_FOOTER_PRINT === "1")
            console.warn(`FOOTER ${name} ${lang} ${width} ${JSON.stringify(got)}`);
          const { labels, reports, reportFirst, lines, clipped, outside, overlaps } = got;
          expect({ labels, reports, reportFirst }).toEqual(FOOTERS[`${name} ${lang} ${width}`]);
          expect({ lines, clipped, outside, overlaps }).toEqual({ lines: width < 600 ? 2 : 1, clipped: [], outside: [], overlaps: [] });
        }, 60_000);

  for (const lang of ["en", "es", "ja"])
    it(`the persona form (Agents › Start › New persona), ${lang}, 390px`, async () => {
      if (!browser) return;
      await s!.settings({ language: lang });
      const p: Page = await browser!.newPage({ viewport: { width: 390, height: 844 } });
      await signInPage(p, s!.stateDir, s!.base, "/agents?ws=north&start=1");
      await p.waitForSelector("#ag-dlg[open]", { timeout: 20_000 });
      await p.waitForSelector('#ag-persona [data-pid="planner"]');
      await p.click('[data-x="newp"]');
      await p.waitForSelector("#pe-form-dlg[open]");
      await p.waitForFunction(() => !!document.querySelector("#pe-form-dlg [data-den-report], #pe-form-dlg [data-dk-report-open]"), null, { timeout: 10_000 });
      const got = await footerOf(p as never, "#pe-form-dlg");
      await p.close();
      if (process.env.DEN_FOOTER_PRINT === "1") console.warn(`FOOTER persona ${lang} 390 ${JSON.stringify(got)}`);
      const { labels, reports, reportFirst, lines, clipped, outside, overlaps, short } = got;
      expect({ labels, reports, reportFirst }).toEqual(FOOTERS[`persona ${lang} 390`]);
      expect({ lines, clipped, outside, overlaps, fullWidth: short <= 1 }).toEqual({ lines: 2, clipped: [], outside: [], overlaps: [], fullWidth: true });
    }, 60_000);

  it("the persona form's Report takes Den's words on a fresh page", async () => {
    if (!browser) return;
    await s!.settings({ language: "es" });
    const p: Page = await browser!.newPage({ viewport: { width: 390, height: 844 } });
    await p.route(`${s!.base}/i18n/es.js?v=*`, async (r) => {
      const res = await r.fetch();
      r.fulfill({ response: res, body: (await res.text()) + ';window.denMessages.es["fb.title"] = "⟦fb.title⟧";' });
    });
    await signInPage(p, s!.stateDir, s!.base, "/agents?ws=north&start=1");
    await p.waitForSelector("#ag-dlg[open]", { timeout: 20_000 });
    await p.waitForSelector('#ag-persona [data-pid="planner"]');
    await p.click('[data-x="newp"]');
    await p.waitForSelector("#pe-form-dlg[open]");
    await p.waitForFunction(() => !!document.querySelector("#pe-form-dlg [data-den-report], #pe-form-dlg [data-dk-report-open]"), null, { timeout: 10_000 });
    const got = await footerOf(p as never, "#pe-form-dlg");
    await p.close();
    expect({ first: got.labels[0], reports: got.reports }).toEqual({ first: "⟦fb.title⟧", reports: 1 });
  }, 60_000);
});
